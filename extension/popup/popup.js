const $ = (id) => document.getElementById(id);
const get = async (k, d) => (await chrome.storage.local.get(k))[k] ?? d;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let ctx = null; // { tabId, origin, domain }

const prettyStore = (domain) => {
  const stem = domain.split(".").slice(-2, -1)[0] || domain;
  return stem.charAt(0).toUpperCase() + stem.slice(1);
};
const color = (c) => (c >= 70 ? "var(--good)" : c >= 40 ? "var(--mid)" : "var(--bad)");
const ago = (iso) => {
  if (!iso) return "date unknown";
  const d = Math.round((Date.now() - Date.parse(iso)) / 864e5);
  return d <= 0 ? "seen today" : d === 1 ? "seen yesterday" : d < 60 ? `seen ${d}d ago` : `seen ${Math.round(d / 30)}mo ago`;
};

async function init() {
  $("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
  $("addkey").addEventListener("click", () => chrome.runtime.openOptionsPage());
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url;
  try { url = new URL(tab?.url || ""); } catch { url = null; }
  if (!url || !/^https?:$/.test(url.protocol)) { $("nosite").hidden = false; return; }
  const { apiKey } = await get("settings", {});
  if (!apiKey) { $("nokey").hidden = false; return; }

  const domain = url.hostname.replace(/^(www|m|shop|store)\./, "");
  ctx = { tabId: tab.id, origin: url.origin, domain };
  $("main").hidden = false;
  $("domain").textContent = domain;
  const prefs = await get(`prefs:${domain}`, {});
  $("store").value = prefs.store || prettyStore(domain);
  $("item").value = prefs.item || "";

  $("quick").addEventListener("click", () => start("quick"));
  $("deep").addEventListener("click", () => start("deep"));
  $("try").addEventListener("click", tryCodes);
  chrome.storage.onChanged.addListener((ch) => {
    if (ch[`res:${domain}`]) renderResults(ch[`res:${domain}`].newValue);
    if (ch[`try:${domain}`]) renderTry(ch[`try:${domain}`].newValue);
  });
  renderResults(await get(`res:${domain}`, null));
  renderTry(await get(`try:${domain}`, null));
}

async function start(mode) {
  const store = $("store").value.trim() || prettyStore(ctx.domain), item = $("item").value.trim();
  await chrome.storage.local.set({ [`prefs:${ctx.domain}`]: { store, item } });
  await chrome.runtime.sendMessage({ type: "hunt", domain: ctx.domain, store, item, mode });
}

function renderResults(res) {
  // a job with no progress for 3 minutes died with the background worker; let the user restart it
  const running = res?.status === "running" && Date.now() - (res.started || 0) < 180e3;
  $("status").hidden = !running;
  $("statustext").textContent = res?.progress || "";
  $("quick").disabled = $("deep").disabled = running;
  $("error").hidden = res?.status !== "error";
  $("error").textContent = res?.error || "";
  if (running || !res?.ranked) {
    if (!running && res?.status !== "error") $("results").replaceChildren();
    $("verdict").hidden = $("savewrap").hidden = true;
    return;
  }

  const list = res.ranked.filter((r) => r.confidence >= 5).slice(0, 12);
  $("results").replaceChildren(...list.map(card));
  $("meta").textContent = list.length
    ? `${res.mode === "deep" ? "Deep hunt" : "Quick scan"} · ${res.pages} pages read · ${new Date(res.ts).toLocaleString()}`
    : res.mode === "deep" ? `Deep hunt · searched ${res.pages} pages${res.swept ? ", every source" : ""} · ${new Date(res.ts).toLocaleString()}`
    : "Nothing yet. A deep hunt searches harder.";
  $("trybar").hidden = !list.length;

  const best = list[0]?.confidence || 0;
  $("verdict").hidden = best >= 70;
  $("verdict").textContent = !list.length
    ? (res.swept ? "No public code turned up anywhere for this store right now. Try the other ways to save below."
                 : "No codes yet. Run a deep hunt; it sweeps every source before giving up.")
    : res.mode !== "deep" ? "No strongly confirmed code yet. Try these, or run a deep hunt to search harder."
    : "No strongly confirmed code. These are the best leads; let codehunt try them in your cart.";
  const sv = res.savings || [];
  $("savewrap").hidden = !sv.length;
  $("savewrap").open = best < 70;
  $("savings").replaceChildren(...sv.map((x) => el("li", {},
    el("div", { className: "kind", textContent: x.kind + (x.own ? " · from the store" : "") }),
    x.url ? el("a", { href: x.url, target: "_blank", rel: "noopener", textContent: x.text }) : el("span", { textContent: x.text }))));
}

function card(r) {
  const code = el("button", { className: "code", textContent: r.code, title: "Copy code" });
  code.addEventListener("click", async () => {
    await navigator.clipboard.writeText(r.code);
    code.classList.add("copied"); code.title = "Copied"; setTimeout(() => code.classList.remove("copied"), 1200);
  });
  const vote = el("div", { className: "vote" });
  for (const [label, outcome, tip] of [["✓", "worked", "It worked"], ["✗", "failed", "It didn't work"]]) {
    const b = el("button", { textContent: label, title: tip, ariaLabel: tip });
    b.addEventListener("click", async () => {
      await chrome.runtime.sendMessage({ type: "report", domain: ctx.domain, store: $("store").value.trim(), code: r.code, outcome });
      vote.querySelectorAll("button").forEach((x) => x.classList.remove("on")); b.classList.add("on");
    });
    vote.append(b);
  }
  const flags = r.flags.length ? el("span", { className: r.flags.includes("you verified") && r.flags.length === 1 ? "flag good" : "flag", textContent: ` · ${r.flags.join(", ")}` }) : "";
  return el("li", {},
    el("div", { className: "row" }, code,
      el("span", { className: "disc", textContent: r.discount || "", title: r.context || "" }),
      el("span", { className: "pct", textContent: `${Math.round(r.confidence)}%`, style: `color:${color(r.confidence)}` })),
    el("div", { className: "bar" }, el("i", { style: `width:${r.confidence}%;background:${color(r.confidence)}` })),
    el("div", { className: "sub" },
      el("span", {}, `${r.sources} source${r.sources > 1 ? "s" : ""} · ${ago(r.newest)}`, flags), vote));
}

function tryCodes() {
  // permissions.request must run straight from the click, before any await
  chrome.permissions.request({ origins: [`${ctx.origin}/*`] }, async (granted) => {
    if (!granted) { $("trylog").textContent = "Permission is needed to type codes into this site's cart."; return; }
    const { ranked = [] } = await get(`res:${ctx.domain}`, {});
    // skip codes already tried here, so pressing again works through the next batch
    const tried = new Set((await get(`try:${ctx.domain}`, { log: [] })).log.map((l) => l.code));
    const codes = ranked.filter((r) => r.confidence >= 3 && !tried.has(r.code) && !r.flags.some((f) => f.startsWith("failed")))
      .slice(0, 8).map((r) => r.code);
    if (!codes.length) { $("trylog").textContent = "Every code found has been tried here. Run a deep hunt for more."; return; }
    await chrome.runtime.sendMessage({ type: "try", tabId: ctx.tabId, domain: ctx.domain, store: $("store").value.trim(), codes });
  });
}

function renderTry(t) {
  if (!t) return;
  $("try").disabled = !!t.running;
  $("try").textContent = t.running ? `Trying ${t.current || ""}…` : t.log.some((l) => l.status === "worked") ? "Try top codes in my cart" : t.log.length ? "Try the next codes" : "Try top codes in my cart";
  const rows = t.log.map((l) => el("div", { className: l.status }, el("b", { textContent: l.code }), `${l.status}: ${l.note || ""}`));
  const win = t.log.find((l) => l.status === "worked");
  if (!t.running && win) rows.push(el("div", { className: "worked" }, `✓ ${win.code} is applied in your cart.`));
  if (!t.running && t.log.length && !win) rows.push(el("div", {}, "None of these applied. Press again to try the next batch."));
  $("trylog").replaceChildren(...rows);
}

init();
