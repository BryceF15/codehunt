import { hunt, domainOf } from "./lib/hunt.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FC = "https://api.firecrawl.dev/v2";

// ------------------------------------------------------------------ storage (this device only)

const store = {
  get(k, d) { try { const v = localStorage.getItem("codehunt:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("codehunt:" + k, JSON.stringify(v)); } catch { /* private mode: run without saving */ } },
  del(k) { try { localStorage.removeItem("codehunt:" + k); } catch {} },
};
const settings = () => ({ conn: "direct", apiKey: "", relayUrl: "", relayToken: "", perQuery: 5, exhaustive: true, ...store.get("settings", {}) });

// ------------------------------------------------------------------ Firecrawl client (direct or through your relay)

class ConnError extends Error {}

function firecrawl(cfg) {
  const relay = cfg.conn === "relay";
  const base = relay ? cfg.relayUrl.replace(/\/+$/, "") + "/v2" : FC;
  const auth = relay ? { "X-Codehunt-Token": cfg.relayToken } : { Authorization: `Bearer ${cfg.apiKey}` };
  const post = async (path, body) => {
    const reqId = crypto.randomUUID(); // reused on retries so a paid lookup isn't charged twice
    for (let i = 0; i < 5; i++) {
      let r;
      try {
        r = await fetch(base + path, { method: "POST", body: JSON.stringify(body),
          headers: { ...auth, "Content-Type": "application/json", ...(body.alexandria ? { "x-request-id": reqId } : {}) } });
      } catch {
        if (i < 1) { await sleep(1500); continue; }
        throw new ConnError(relay ? "Couldn't reach your relay. Check its URL in Settings."
          : "This browser couldn't call Firecrawl directly. Set up the free relay (Settings → My relay).");
      }
      if (r.status === 429 || r.status >= 500) { await sleep(Number(r.headers.get("retry-after")) * 1000 || Math.min(30000, 2000 * 2 ** i)); continue; }
      if (r.status === 401 || r.status === 403) throw new ConnError(relay ? "The relay rejected the passphrase." : "Firecrawl rejected the API key.");
      if (r.status === 402) throw new ConnError("Out of Firecrawl credits.");
      if (!r.ok) throw new Error(`Firecrawl ${r.status}`);
      return r.json();
    }
    throw new ConnError("Firecrawl is busy; try again in a minute.");
  };
  const soft = (fn, fallback) => async (...a) => { try { return await fn(...a); } catch (e) { if (e instanceof ConnError) throw e; return fallback; } };
  const search = soft(async (q) => {
    const { query, ...extra } = typeof q === "string" ? { query: q } : q;
    const j = await post("/search", { query, limit: cfg.perQuery, ...extra, scrapeOptions: { formats: ["markdown"], onlyMainContent: true } });
    const rows = Array.isArray(j.data) ? j.data : j.data?.web || [];
    return rows.filter((x) => x.url).map((x) => ({ url: x.url, markdown: x.markdown || x.description || "" }));
  }, []);
  return {
    coupons: soft(async (s, name, extra = {}) => {
      const j = await post("/scrape", { alexandria: { provider: "firecrawl", capability: "coupon-waterfall",
        options: { store: s, mode: "merge", max_credits: 25, ...(name ? { store_name: name } : {}), ...extra } } });
      return j.data?.alexandria?.[0]?.data?.coupons || [];
    }, []),
    scrape: soft(async (url) => {
      const j = await post("/scrape", { url, formats: ["markdown"], onlyMainContent: false });
      return j.data?.markdown ? { url, markdown: j.data.markdown } : null;
    }, null),
    async searchMany(qs, tick) {
      const out = [];
      for (let i = 0; i < qs.length; i += 4) { out.push(...(await Promise.all(qs.slice(i, i + 4).map(search))).flat()); tick?.(); }
      return out;
    },
  };
}

// ------------------------------------------------------------------ input → store + site

export function parseStore(raw) {
  const t = raw.trim();
  if (/\.[a-z]{2,}/i.test(t) && !/\s/.test(t)) {
    const site = domainOf(/^https?:/i.test(t) ? t : "https://" + t).replace(/^(shop|store)\./, "");
    const stem = site.split(".").slice(-2, -1)[0] || site;
    return { site, name: stem.charAt(0).toUpperCase() + stem.slice(1) };
  }
  return { site: null, name: t };
}

// ------------------------------------------------------------------ search

let busy = false;
async function run(mode) {
  if (busy) return;
  const raw = $("store").value.trim();
  if (!raw) return;
  const cfg = settings();
  if (cfg.conn === "direct" ? !cfg.apiKey : !(cfg.relayUrl && cfg.relayToken)) { $("settings").showModal(); return; }
  const { site, name } = parseStore(raw);
  const item = $("item").value.trim();
  const key = (site || name.toLowerCase());
  busy = true; setBusy(true, "Starting…");
  $("error").hidden = true; $("verdict").hidden = $("saveWrap").hidden = true; $("results").replaceChildren(); $("meta").textContent = "";
  history.replaceState(null, "", `?store=${encodeURIComponent(raw)}${item ? `&item=${encodeURIComponent(item)}` : ""}`);
  let lock = null;
  try { lock = await navigator.wakeLock?.request("screen"); } catch {} // a deep hunt takes a minute or two; keep the phone awake
  try {
    const memory = { stats: store.get("stats", {}), outcomes: store.get("outcomes", []) };
    const r = await hunt({ store: name, site, item, mode, exhaustive: cfg.exhaustive, fc: firecrawl(cfg), memory,
      onProgress: (p) => setBusy(true, p) });
    const res = { key, raw, name, site, item, mode, ts: Date.now(), ranked: r.ranked.slice(0, 40), savings: r.savings, swept: r.swept, pages: r.pages };
    store.set("res:" + key, res);
    const recent = [raw, ...store.get("recent", []).filter((x) => x.toLowerCase() !== raw.toLowerCase())].slice(0, 8);
    store.set("recent", recent);
    render(res);
  } catch (e) {
    $("error").hidden = false; $("error").textContent = e.message;
  } finally {
    busy = false; setBusy(false); lock?.release?.().catch(() => {}); renderRecent();
  }
}

function setBusy(on, text = "") {
  $("status").hidden = !on; $("statusText").textContent = text;
  document.querySelectorAll("#searchForm button").forEach((b) => (b.disabled = on));
}

// ------------------------------------------------------------------ render

const color = (c) => (c >= 70 ? "var(--good)" : c >= 40 ? "var(--mid)" : "var(--bad)");
const ago = (iso) => {
  if (!iso) return "date unknown";
  const d = Math.round((Date.now() - Date.parse(iso)) / 864e5);
  return d <= 0 ? "seen today" : d === 1 ? "seen yesterday" : d < 60 ? `seen ${d}d ago` : `seen ${Math.round(d / 30)}mo ago`;
};
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 1400); }

export function render(res) {
  const list = res.ranked.filter((r) => r.confidence >= 5).slice(0, 15);
  $("results").replaceChildren(...list.map((r) => card(r, res)));
  const best = list[0]?.confidence || 0;
  $("verdict").hidden = best >= 70;
  $("verdict").textContent = !list.length
    ? (res.swept ? "No public code turned up anywhere for this store right now. See other ways to save below."
                 : "No codes yet. A deep hunt sweeps every source before giving up.")
    : res.mode !== "deep" ? "No strongly confirmed code yet. Try these, or run a deep hunt."
    : "No strongly confirmed code. These are the best leads, most likely first.";
  const sv = res.savings || [];
  $("saveWrap").hidden = !sv.length; $("saveWrap").open = best < 70;
  $("savings").replaceChildren(...sv.map((x) => el("li", {},
    el("div", { className: "kind", textContent: x.kind + (x.own ? " · from the store" : "") }),
    x.url ? el("a", { href: x.url, target: "_blank", rel: "noopener", textContent: x.text }) : el("span", { textContent: x.text }))));
  $("meta").textContent = `${res.mode === "deep" ? "Deep hunt" : "Quick scan"} for ${res.site || res.name} · ${res.pages} pages${res.swept ? ", every source" : ""} · ${new Date(res.ts).toLocaleString()}`;
}

function card(r, res) {
  const code = el("button", { className: "code", textContent: r.code, ariaLabel: `Copy ${r.code}` });
  code.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(r.code); } catch {
      const t = el("textarea", { value: r.code }); document.body.append(t); t.select(); document.execCommand("copy"); t.remove();
    }
    code.classList.add("copied"); toast(`Copied ${r.code}`); setTimeout(() => code.classList.remove("copied"), 1400);
  });
  const vote = el("div", { className: "vote" });
  for (const [label, outcome, tip] of [["✓", "worked", "It worked"], ["✗", "failed", "It didn't work"]]) {
    const b = el("button", { textContent: label, ariaLabel: tip, title: tip });
    b.addEventListener("click", () => { report(res, r.code, outcome); render(res); toast(outcome === "worked" ? "Nice. Noted." : "Noted; it'll rank lower."); });
    vote.append(b);
  }
  const good = r.flags.length === 1 && r.flags[0] === "you verified";
  return el("li", {},
    el("div", { className: "row" }, code,
      el("span", { className: "disc", textContent: r.discount || "", title: r.context || "" }),
      el("span", { className: "pct", textContent: `${Math.round(r.confidence)}%`, style: `color:${color(r.confidence)}` })),
    el("div", { className: "bar" }, el("i", { style: `width:${r.confidence}%;background:${color(r.confidence)}` })),
    el("div", { className: "sub" },
      el("span", {}, `${r.sources} source${r.sources > 1 ? "s" : ""} · ${ago(r.newest)}`,
        r.flags.length ? el("span", { className: good ? "flag good" : "flag", textContent: ` · ${r.flags.join(", ")}` }) : ""),
      vote));
}

// Same learning as the extension: sources whose codes fail count for less next time.
function report(res, code, outcome) {
  const stats = store.get("stats", {});
  for (const d of res.ranked.find((r) => r.code === code)?.domains || []) {
    stats[d] ??= { good: 0, bad: 0 }; stats[d][outcome === "worked" ? "good" : "bad"]++;
  }
  const outcomes = store.get("outcomes", []).filter((o) => Date.now() - o.ts < 90 * 864e5);
  outcomes.push({ store: res.name.toLowerCase(), code, outcome, ts: Date.now() });
  store.set("stats", stats); store.set("outcomes", outcomes);
  for (const r of res.ranked) if (r.code === code) {
    r.flags = r.flags.filter((f) => !/you verified|failed for you/.test(f));
    if (outcome === "worked") { r.confidence = Math.max(r.confidence, 95); r.flags.push("you verified"); }
    else { r.confidence = Math.round(r.confidence * 1.5) / 10; r.flags.push("failed for you"); }
  }
  res.ranked.sort((a, b) => b.confidence - a.confidence);
  store.set("res:" + res.key, res);
}

function renderRecent() {
  const recent = store.get("recent", []);
  $("recent").hidden = !recent.length;
  $("recentList").replaceChildren(...recent.map((raw) => {
    const b = el("button", { type: "button", textContent: raw });
    b.addEventListener("click", () => {
      $("store").value = raw;
      const { site, name } = parseStore(raw);
      const res = store.get("res:" + (site || name.toLowerCase()), null);
      if (res) { $("item").value = res.item || ""; $("error").hidden = true; render(res); window.scrollTo({ top: 0, behavior: "smooth" }); }
    });
    return b;
  }));
}

// ------------------------------------------------------------------ settings

function openSettings() {
  const s = settings();
  document.querySelector(`input[name=conn][value=${s.conn}]`).checked = true;
  $("apiKey").value = s.apiKey; $("relayUrl").value = s.relayUrl; $("relayToken").value = s.relayToken;
  $("perQuery").value = String(s.perQuery); $("exhaustive").checked = s.exhaustive !== false;
  syncConn(); $("settings").showModal();
}
function syncConn() {
  const relay = document.querySelector("input[name=conn]:checked").value === "relay";
  $("directFields").hidden = relay; $("relayFields").hidden = !relay;
}

function init() {
  let mode = "quick";
  $("searchForm").addEventListener("click", (e) => { if (e.target.dataset?.mode) mode = e.target.dataset.mode; });
  $("searchForm").addEventListener("submit", (e) => { e.preventDefault(); run(e.submitter?.dataset.mode || mode); });
  $("openSettings").addEventListener("click", openSettings);
  document.querySelectorAll("input[name=conn]").forEach((r) => r.addEventListener("change", syncConn));
  $("settings").addEventListener("close", () => {
    if ($("settings").returnValue !== "save") return;
    store.set("settings", { conn: document.querySelector("input[name=conn]:checked").value, apiKey: $("apiKey").value.trim(),
      relayUrl: $("relayUrl").value.trim(), relayToken: $("relayToken").value, perQuery: Number($("perQuery").value), exhaustive: $("exhaustive").checked });
    toast("Saved");
  });
  $("forget").addEventListener("click", () => { store.del("stats"); store.del("outcomes"); toast("Learned results cleared"); });

  const q = new URLSearchParams(location.search);
  if (q.get("store")) {
    $("store").value = q.get("store"); $("item").value = q.get("item") || "";
    const { site, name } = parseStore(q.get("store"));
    const res = store.get("res:" + (site || name.toLowerCase()), null);
    if (res) render(res);
  }
  renderRecent();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
init();
