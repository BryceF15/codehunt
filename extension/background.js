import { hunt } from "./lib/hunt.js";
import { tryCode, readOutcome } from "./lib/tester.js";

const FC = "https://api.firecrawl.dev/v2";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (k, d) => (await chrome.storage.local.get(k))[k] ?? d;
const set = (k, v) => chrome.storage.local.set({ [k]: v });

// ------------------------------------------------------------------ Firecrawl client

function firecrawl(key, perQuery) {
  const post = async (path, body) => {
    const reqId = crypto.randomUUID(); // same id on retries, so a paid lookup is never charged twice
    for (let i = 0; i < 5; i++) {
      let r;
      try {
        r = await fetch(FC + path, { method: "POST", body: JSON.stringify(body),
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(body.alexandria ? { "x-request-id": reqId } : {}) } });
      } catch { await sleep(2000 * (i + 1)); continue; } // network blip
      if (r.status === 429 || r.status >= 500) {
        const wait = Number(r.headers.get("retry-after")) * 1000 || Math.min(30000, 2000 * 2 ** i);
        await sleep(wait); continue;
      }
      if (r.status === 401) throw new Error("Firecrawl rejected the API key. Check it in Settings.");
      if (r.status === 402) throw new Error("Out of Firecrawl credits.");
      if (!r.ok) throw new Error(`Firecrawl ${r.status}: ${(await r.text()).slice(0, 160)}`);
      return r.json();
    }
    throw new Error("Firecrawl is busy; try again in a minute.");
  };
  const search = async (q) => {
    const { query, ...extra } = typeof q === "string" ? { query: q } : q;
    try {
      const j = await post("/search", { query, limit: perQuery, ...extra, scrapeOptions: { formats: ["markdown"], onlyMainContent: true } });
      const rows = Array.isArray(j.data) ? j.data : j.data?.web || [];
      return rows.filter((r) => r.url).map((r) => ({ url: r.url, markdown: r.markdown || r.description || "" }));
    } catch (e) { if (/API key|credits/.test(e.message)) throw e; console.warn("search failed", query, e); return []; }
  };
  return {
    async coupons(store, storeName, extra = {}) {
      try {
        const j = await post("/scrape", { alexandria: { provider: "firecrawl", capability: "coupon-waterfall",
          options: { store, mode: "merge", max_credits: 25, ...(storeName ? { store_name: storeName } : {}), ...extra } } });
        return j.data?.alexandria?.[0]?.data?.coupons || [];
      } catch (e) { if (/API key|credits/.test(e.message)) throw e; console.warn("coupon feed failed", e); return []; }
    },
    async scrape(url) {
      try {
        const j = await post("/scrape", { url, formats: ["markdown"], onlyMainContent: false });
        return j.data?.markdown ? { url, markdown: j.data.markdown } : null;
      } catch (e) { if (/API key|credits/.test(e.message)) throw e; return null; }
    },
    async searchMany(queries, tick) {
      const out = [];
      for (let i = 0; i < queries.length; i += 4) {
        const batch = await Promise.all(queries.slice(i, i + 4).map(search));
        out.push(...batch.flat()); tick?.();
      }
      return out;
    },
  };
}

// ------------------------------------------------------------------ jobs (state lives in storage; the worker can restart)

async function runHunt({ domain, store, item, mode }) {
  const key = `res:${domain}`;
  const job = await get(key, {});
  if (job.status === "running" && Date.now() - job.started < 5 * 60e3) return;
  const { apiKey, perQuery = 5, exhaustive = true } = await get("settings", {});
  if (!apiKey) return set(key, { status: "error", error: "Add your Firecrawl API key in Settings first." });
  await set(key, { ...job, status: "running", started: Date.now(), mode, progress: "Starting…" });
  const alive = setInterval(() => chrome.runtime.getPlatformInfo(), 20e3); // keeps the worker up during long fetches
  try {
    const memory = { stats: await get("stats", {}), outcomes: await get("outcomes", []) };
    const progress = (p) => chrome.storage.local.set({ [key]: { status: "running", started: Date.now(), mode, progress: p } });
    const r = await hunt({ store, site: domain, item, mode, exhaustive, fc: firecrawl(apiKey, perQuery), memory, onProgress: progress });
    await set(key, { status: "done", mode, ts: Date.now(), store, item, ranked: r.ranked.slice(0, 40), savings: r.savings,
      swept: r.swept, pages: r.pages });
  } catch (e) {
    await set(key, { status: "error", error: e.message });
  } finally { clearInterval(alive); }
}

async function report(domain, store, code, outcome) {
  const res = await get(`res:${domain}`, {});
  const doms = res.ranked?.find((r) => r.code === code)?.domains || [];
  const stats = await get("stats", {});
  for (const d of doms) { stats[d] ??= { good: 0, bad: 0 }; stats[d][outcome === "worked" ? "good" : "bad"]++; }
  const outcomes = (await get("outcomes", [])).filter((o) => Date.now() - o.ts < 90 * 864e5);
  outcomes.push({ store: store.toLowerCase(), code, outcome, ts: Date.now() });
  // re-rank the saved results now instead of waiting for the next hunt
  for (const r of res.ranked || []) if (r.code === code) {
    r.flags = r.flags.filter((f) => !/you verified|failed for you/.test(f));
    if (outcome === "worked") { r.confidence = Math.max(r.confidence, 95); r.flags.push("you verified"); }
    else { r.confidence = Math.round(r.confidence * 1.5) / 10; r.flags.push("failed for you"); }
  }
  res.ranked?.sort((a, b) => b.confidence - a.confidence);
  await chrome.storage.local.set({ stats, outcomes, ...(res.ranked ? { [`res:${domain}`]: res } : {}) });
}

function waitForLoad(tabId, ms = 15000) {
  return new Promise((resolve) => {
    const done = () => { chrome.tabs.onUpdated.removeListener(fn); clearTimeout(t); resolve(); };
    const fn = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    const t = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(fn);
  });
}

async function runTry({ tabId, domain, store, codes }) {
  const key = `try:${domain}`;
  const prev = await get(key, { log: [] });
  const log = prev.log.some((l) => l.status === "worked") ? [] : prev.log; // keep history so batches don't repeat
  const put = (extra = {}) => set(key, { running: true, log, ...extra });
  await put();
  let before = null;
  try {
    for (const code of codes) {
      await put({ current: code });
      let r;
      try {
        [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, func: tryCode, args: [code, before] });
      } catch {
        r = null; // page navigated mid-try
      }
      if (!r) {
        await waitForLoad(tabId);
        [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, func: readOutcome, args: [before] });
      }
      before ??= r.before ?? null;
      log.push({ code, ...r });
      if (r.status === "worked" || r.status === "failed") await report(domain, store, code, r.status);
      if (["worked", "bot", "nofield"].includes(r.status)) break; // keep the working code applied
      await put();
      await sleep(3000 + Math.random() * 3000); // polite pace, like a person
    }
  } catch (e) {
    log.push({ code: "", status: "error", note: e.message });
  }
  await set(key, { running: false, log, ts: Date.now() });
}

// ------------------------------------------------------------------ messages

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.type === "hunt") runHunt(msg);
    else if (msg.type === "try") runTry(msg);
    else if (msg.type === "report") await report(msg.domain, msg.store, msg.code, msg.outcome);
    sendResponse({ ok: true });
  })();
  return true;
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") chrome.runtime.openOptionsPage();
});
