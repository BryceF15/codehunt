// codehunt core: queries, extraction, scoring, the deep-hunt loop. No chrome.* here, so it is testable in Node.

export const AGGREGATORS = new Set(["retailmenot.com", "couponfollow.com", "knoji.com", "dealspotr.com", "wethrift.com",
  "coupons.com", "groupon.com", "savings.com", "couponbirds.com", "hotdeals.com", "dontpayfull.com", "couponcabin.com",
  "joinhoney.com", "capitaloneshopping.com", "simplycodes.com", "couponchief.com", "promopro.com", "goodshop.com",
  "couponbind.com", "dealdrop.com", "promocodes.com", "offers.com", "couponupto.com", "gedd.it", "dealmoon.com"]);
export const FEEDS = { "joinhoney.com": 1.5, "dealnews.com": 1.1, "dealsea.com": 1.0, "promocodes.com": 0.6,
  "coupons.com": 0.6, "savings.com": 0.6, "hotukdeals.com": 1.1, "mydealz.de": 1.1, "ozbargain.com.au": 1.1 };
export const COMMUNITY = { "milled.com": 1.6, "reddit.com": 1.0, "slickdeals.net": 1.2, "x.com": 0.7, "twitter.com": 0.7,
  "instagram.com": 0.7, "youtube.com": 0.7, "tiktok.com": 0.6, "facebook.com": 0.6 };

export const domainOf = (url) => {
  try { return new URL(url).hostname.toLowerCase().replace(/^(www|m|old|new|amp)\./, ""); }
  catch { return String(url).toLowerCase(); }
};

export function baseWeight(dom, slug, site) {
  if ((site && dom.includes(site)) || (slug && dom.replace(/-/g, "").includes(slug))) return 2.0; // store's own site
  for (const [k, w] of Object.entries({ ...FEEDS, ...COMMUNITY })) if (dom.endsWith(k)) return w;
  for (const a of AGGREGATORS) if (dom.endsWith(a)) return 0.6; // reposts dead codes forever
  return 0.8;
}

// ------------------------------------------------------------------ dates (as day numbers)

const DAY = 86400000;
export const dayNum = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY);
export const todayNum = () => { const t = new Date(); return dayNum(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
export const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const numOf = (iso) => (iso ? dayNum(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10)) : null);

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DATE = /\b(?<mon>jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(?<d>\d{1,2})(?:st|nd|rd|th)?,?\s+(?<y>20\d\d)\b|\b(?<iy>20\d\d)-(?<im>\d\d)-(?<id>\d\d)\b|\b(?<um>\d{1,2})\/(?<ud>\d{1,2})\/(?<uy>20\d\d|\d\d)\b|\b(?<n>\d+)\s+(?<unit>hour|day|week|month|year)s?\s+ago\b|\b(?<rel>today|yesterday)\b/gi;
const EXPIRY_LEAD = /(expir\w*|ends?|valid (?:until|through|thru)|good (?:until|through)|exp\.?)[^.\n]{0,24}?(?:on|:)?\s*$/i;
const UNIT = { hour: 0, day: 1, week: 7, month: 30, year: 365 };

export function parseDates(text, today) {
  const out = [];
  for (const m of text.matchAll(DATE)) {
    const g = m.groups; let d;
    if (g.mon) d = dayNum(+g.y, MON[g.mon.slice(0, 3).toLowerCase()], +g.d);
    else if (g.iy) d = dayNum(+g.iy, +g.im, +g.id);
    else if (g.um) { let y = +g.uy; if (y < 100) y += 2000; d = dayNum(y, +g.um, +g.ud); }
    else if (g.n) d = today - UNIT[g.unit.toLowerCase()] * +g.n;
    else d = g.rel.toLowerCase() === "today" ? today : today - 1;
    if (Number.isNaN(d)) continue;
    out.push({ d, exp: EXPIRY_LEAD.test(text.slice(Math.max(0, m.index - 25), m.index)) });
  }
  return out;
}

// ------------------------------------------------------------------ extraction

const STOP = new Set(`CODE CODES PROMO COUPON COUPONS DISCOUNT DISCOUNTS VOUCHER FREE SHIPPING OFFER OFFERS SALE DEAL DEALS
SAVE SAVINGS HTTPS HTTP HTML JSON USD CAD EUR GBP FAQ SKU PDF NONE NULL TRUE FALSE EXPIRED VERIFIED WORKING WORKS
TODAY CLICK HERE ORDER ORDERS SHOP STORE ONLINE CHECKOUT APPLY ENTER BELOW ABOVE REVEAL SHOW COPY COPIED GET
JANUARY FEBRUARY MARCH APRIL JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER BLACK FRIDAY CYBER MONDAY
EDIT REPLY SHARE REPORT DELETED REMOVED UPVOTE LOGIN SIGNUP EMAIL TERMS USA NEW BEST TOP LAST UPDATED STUDENT
STUDENTS MILITARY REDDIT TWITTER INSTAGRAM TIKTOK YOUTUBE ANSWER POSTED THANKS PLEASE ANYONE DOES WORK SITE`.split(/\s+/));

const TRIGGER = /\b(promo|coupon|discount|voucher|code|codes|checkout|apply|enter|use)\b/i;
const AFTER_CODE = /\b(?:promo|coupon|discount|voucher|referral)?\s*codes?\s*(?:is|was|:|-|–|=|of)?\s*["'`*\[(“‘]*\s*([A-Za-z0-9][A-Za-z0-9-]{2,24})/gi;
const CAPS = /(?<![A-Za-z0-9/@.#_=?&%-])([A-Z0-9][A-Z0-9-]{3,24})(?![A-Za-z0-9/@._=-])/g;
const DISCOUNT = /(\d{1,2})\s?%\s?off|\$\s?(\d{1,4})\s?off|£\s?(\d{1,4})\s?off|free\s+shipping|bogo|buy one get one/i;
const POS = /\b(worked|works|working|verified|confirmed|success(?:ful(?:ly)?)?|still valid|just used|valid today|legit)\b/gi;
const NEG = /\b(expired|didn'?t work|doesn'?t work|does not work|did not work|not working|invalid|no longer|dead|ended|not valid|isn'?t valid)\b/gi;
// Leaked internal codes aren't ours to use; one-shot personal codes won't work for anyone else.
const RESTRICTED = /\b(employee|staff|internal|associate discount|partner only|single[- ]use|one[- ]time use|unique code|personal code)\b/i;
const USED = /used\s+([\d,]+)\s+times/i;
const count = (re, s) => (s.match(re) || []).length;

export function undouble(t) { // "copy code" widgets often render the text twice: SUNTASHASUNTASHA
  const h = t.length / 2;
  return t.length % 2 === 0 && h >= 4 && t.slice(0, h) === t.slice(h) ? t.slice(0, h) : t;
}

const NUMERIC_CODE = /^\d{2,6}-\d{3,8}$|^\d{6,12}$/; // e.g. 15-627820; dates/prices/phones are filtered below
export function plausible(tok, storeWords, explicit = false) {
  const t = tok.toUpperCase().replace(/^-+|-+$/g, "");
  if (explicit && NUMERIC_CODE.test(t) && !/^(19|20)\d\d-?\d{2}-?\d{2}$/.test(t) && !/^\d{3}-\d{3,4}$/.test(t)) return true;
  if (t.length < 4 || t.length > 24 || STOP.has(t) || storeWords.has(t)) return false;
  if (!/[A-Z]/.test(t) || (t.match(/-/g) || []).length > 2) return false;
  if (/^[A-Z]+$/.test(t) && t.length < 5) return false;
  if (/^\d+(?:ST|ND|RD|TH|PM|AM|GB|TB|MB|MM|CM|KG|LB|OZ|K|X|P)$/.test(t)) return false; // 20TH, 4K, 1080P
  if (/^[0-9A-F]{16,}$/.test(t)) return false; // hashes
  return true;
}

const isUpper = (s) => s === s.toUpperCase() && /[A-Z]/.test(s);

export function extract(page, store, today) {
  const md = page.markdown || "";
  if (!md) return [];
  const storeWords = new Set([...(store.match(/[A-Za-z0-9]+/g) || []).map((w) => w.toUpperCase()), store.replace(/\W/g, "").toUpperCase()]);
  const found = new Map();
  for (const m of md.matchAll(AFTER_CODE)) {
    const tok = m[1], start = m.index + m[0].length - tok.length;
    const prev = md[start - 1] || "";
    if ((isUpper(tok) || /\d/.test(tok) || "`*\"'“‘".includes(prev) && prev) && plausible(tok, storeWords, true)) {
      const k = undouble(tok.toUpperCase()); if (!found.has(k)) found.set(k, start);
    }
  }
  for (const m of md.matchAll(CAPS)) {
    const tok = undouble(m[1]);
    if (plausible(tok, storeWords) && TRIGGER.test(md.slice(Math.max(0, m.index - 120), m.index + m[0].length + 60))
        && (/\d/.test(tok) || tok.length >= 6)) {
      const k = tok.toUpperCase(); if (!found.has(k)) found.set(k, m.index);
    }
  }
  const out = [];
  for (const [code, pos] of found) {
    const ctx = md.slice(Math.max(0, pos - 220), pos + 260);   // wide: catches post timestamps
    const a = md.lastIndexOf("\n", pos) + 1;
    let b = md.indexOf("\n", pos); if (b < 0 || b > pos + 260) b = pos + 260;
    const line = md.slice(Math.max(a, pos - 220), b);            // narrow: sentiment belongs to its own line
    const seen = parseDates(ctx, today).filter((x) => !x.exp && x.d <= today).map((x) => x.d);
    const exps = parseDates(line, today).filter((x) => x.exp).map((x) => x.d);
    const used = line.match(USED) || ctx.match(USED);
    out.push({
      code, url: page.url, domain: domainOf(page.url),
      pos: count(POS, line), neg: count(NEG, line), restricted: RESTRICTED.test(line),
      newest: seen.length ? isoOf(Math.max(...seen)) : null,
      expires: exps.length ? isoOf(Math.max(...exps)) : null,
      discount: (line.match(DISCOUNT) || [null])[0],
      used: used ? +used[1].replace(/,/g, "") : 0,
      context: line.replace(/\s+/g, " ").trim().slice(0, 240),
    });
  }
  return out;
}

export function feedMentions(coupons) { // coupon-waterfall records -> mentions
  const out = [];
  for (const c of coupons || []) {
    if (c.likely_personal || !c.code) continue;
    for (const s of c.sources?.length ? c.sources : [{}]) {
      const lw = (s.last_worked_at || c.last_worked_at || "").slice(0, 10) || null;
      const exp = (s.expires_at || c.expires_at || "").slice(0, 10) || null;
      const ver = s.verified ?? c.verified;
      const prov = s.provider || "feed";
      out.push({
        code: c.code.toUpperCase(), url: s.url || prov,
        domain: prov.replace("-com-au", ".com.au").replace("-com", ".com").replace("-de", ".de"),
        pos: (ver ? 2 : 0) + (lw ? 2 : 0), neg: ver === false && !lw ? 1 : 0, restricted: false,
        newest: lw, expires: exp, discount: c.discount || c.description || null,
        used: s.signals?.uses || 0, context: c.description || c.title || "",
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ scoring

export const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export function aggregate(mentions) {
  const by = new Map();
  for (const m of mentions) { if (!by.has(m.code)) by.set(m.code, []); by.get(m.code).push(m); }
  return by;
}

// memory = { stats: {domain: {good, bad}}, outcomes: [{store, code, outcome, ts}] }
export function score(byCode, store, memory = {}, site = null, today = todayNum()) {
  const slug = store.toLowerCase().replace(/\W/g, "");
  const rel = {};
  for (const [d, { good = 0, bad = 0 }] of Object.entries(memory.stats || {})) rel[d] = (2 * (good + 1)) / (good + bad + 2);
  const recent = (memory.outcomes || []).filter((o) => o.store === store.toLowerCase() && Date.now() - o.ts < 30 * DAY);
  const failed = new Set(recent.filter((o) => o.outcome === "failed").map((o) => o.code));
  const worked = new Set(recent.filter((o) => o.outcome === "worked").map((o) => o.code));
  const ranked = [];
  for (const [code, ms] of byCode) {
    const domW = {};
    for (const m of ms) domW[m.domain] = Math.max(domW[m.domain] || 0, baseWeight(m.domain, slug, site) * (rel[m.domain] ?? 1));
    const mass = Object.values(domW).reduce((a, b) => a + b, 0);
    const pos = ms.reduce((a, m) => a + m.pos, 0), neg = ms.reduce((a, m) => a + m.neg, 0);
    const newest = ms.map((m) => m.newest).filter(Boolean).sort().pop() || null;
    const expires = ms.map((m) => m.expires).filter(Boolean).sort().pop() || null;
    const fresh = newest ? Math.exp(-(today - numOf(newest)) / 60) : 0.3;
    // re-advertised after its old expiry date (e.g. the store emailed it again) means it's not dead
    const readvert = ms.filter((m) => !m.expires && m.newest).map((m) => m.newest).sort().pop();
    const expired = !!expires && numOf(expires) < today && !(readvert && numOf(readvert) > numOf(expires));
    const restricted = ms.filter((m) => m.restricted).length > ms.length / 2;
    const disc = ms.map((m) => m.discount).find(Boolean) || null;
    const z = -2.2 + 1.6 * Math.log1p(mass) + 0.7 * Math.min(pos, 4) - 1.1 * Math.min(neg, 4) + 1.6 * fresh
      + 0.4 * !!disc + 0.6 * (!!expires && !expired) - 3.0 * expired
      + 0.3 * Math.log1p(Math.max(...ms.map((m) => m.used)) / 50);
    let conf = 100 * sigmoid(z);
    const flags = [];
    if (worked.has(code)) { conf = Math.max(conf, 95); flags.push("you verified"); }
    if (failed.has(code)) { conf *= 0.15; flags.push("failed for you"); }
    if (expired) flags.push(`expired ${expires}`);
    if (restricted) continue;
    const best = ms.reduce((a, m) => (m.pos - m.neg > a.pos - a.neg ? m : a), ms[0]);
    ranked.push({ code, confidence: Math.round(conf * 10) / 10, discount: disc, sources: Object.keys(domW).length,
      domains: Object.keys(domW).sort(), newest, expires, pos, neg, flags,
      urls: [...new Set(ms.map((m) => m.url))].slice(0, 5), context: best.context });
  }
  return ranked.sort((a, b) => b.confidence - a.confidence);
}

// ------------------------------------------------------------------ queries + the hunt

export function baseQueries(store, item) {
  const m = new Date().toLocaleString("en-US", { month: "long", year: "numeric" });
  const q = [`${store} promo code ${m}`, `${store} discount code that works`, `${store} coupon code reddit`,
    `site:reddit.com ${store} promo code`, `site:slickdeals.net ${store}`, `${store} first order discount code`,
    `${store} student discount code`, `${store} influencer code`, `${store} newsletter signup discount`];
  return item ? [`${item} ${store} promo code`, `${item} discount code ${m}`, ...q] : q;
}
export function broadenQueries(store, item) {
  const q = [`${store} code worked today`, `${store} voucher code`, `${store} promo code twitter`,
    `${store} free shipping code`, `${store} coupon code ${new Date().getFullYear()}`];
  return item ? [...q, `${item} coupon`] : q;
}

// Tier 3: when the normal hunt finds nothing solid, sweep every kind of place a public code can hide.
export const COUPON_SITES = ["retailmenot.com", "couponfollow.com", "knoji.com", "dealspotr.com", "wethrift.com",
  "coupons.com", "savings.com", "couponbirds.com", "dontpayfull.com", "simplycodes.com", "couponchief.com",
  "slickdeals.net", "dealnews.com", "hotukdeals.com", "promocodes.com", "offers.com"];
export function exhaustiveQueries(store, domain, item) {
  const y = new Date().getFullYear();
  const q = [
    { query: `${store} promo code`, includeDomains: COUPON_SITES, limit: 10 },     // every coupon site at once
    ...(domain ? [`site:${domain} "use code"`, `site:${domain} "promo code"`, `site:${domain} discount code terms`] : []),
    `site:milled.com ${store}`, `${store} email "use code"`,                          // store newsletters, archived
    `${store} sponsor code youtube`, `${store} podcast promo code`, `${store} creator code ${y}`,
    `${store} welcome code`, `${store} sitewide code`, `${store} app exclusive code`, `${store} sale code ${y}`,
    `site:x.com ${store} code`, `site:instagram.com ${store} code`, `site:reddit.com ${store} code worked`,
  ];
  return item ? [...q, `"${item}" coupon code`] : q;
}

// Ways to save that aren't a public code: signup offers, ID-verified programs, cashback, etc.
const SAVINGS = [
  ["Email signup", /(\d{1,2})\s?%\s?off[^.\n]{0,60}(sign(ing)? ?up|subscrib|newsletter|join (our|the) (list|email))|(sign ?up|subscribe|newsletter)[^.\n]{0,60}(\d{1,2})\s?%\s?off/i],
  ["First order / app", /(\d{1,2})\s?%\s?off[^.\n]{0,50}(first (order|purchase)|in the app|app order)|(first (order|purchase)|download (the|our) app)[^.\n]{0,50}(\d{1,2})\s?%\s?off/i],
  ["Student / military / healthcare", /(students?|military|veterans?|healthcare|nurses?|teachers?|first responders?)[^.\n]{0,60}(\d{1,2})\s?%\s?(off|discount)|(\d{1,2})\s?%\s?(off|discount)[^.\n]{0,40}(students?|military|veterans?|healthcare|teachers?|first responders?)/i],
  ["Cashback", /(up to\s)?(\d{1,2}(\.\d)?)\s?%\s?cash ?back/i],
  ["Free shipping", /free (standard )?shipping (on|for) (all )?(orders? )?((over|of|above) )?[$£€]\s?\d+\+?/i],
  ["Bundle / sale", /(buy (one|1|two|2)[^.\n]{0,20}get[^.\n]{0,20}(free|\d+%))|(extra \d{1,2}% off sale)|(up to \d{1,2}% off)[^.\n]{0,40}bundles?|bundles?[^.\n]{0,40}up to \d{1,2}% off/i],
];
export function findSavings(pages, store, domain) {
  const found = [], seen = new Set();
  for (const p of pages) {
    const md = p.markdown || ""; if (!md) continue;
    for (const [kind, re] of SAVINGS) {
      const m = md.match(re); if (!m) continue;
      const a = md.lastIndexOf("\n", m.index) + 1, b = md.indexOf("\n", m.index + m[0].length);
      const text = md.slice(Math.max(a, m.index - 80), b < 0 ? m.index + 200 : Math.min(b, m.index + 200)).replace(/[*_#>\[\]\\]|\(http[^)]*\)/g, "").replace(/\s+/g, " ").trim();
      const key = text.toLowerCase().replace(/\W/g, "").slice(0, 60); // one sentence, one entry
      if (text.length < 8 || seen.has(key)) continue;
      seen.add(key);
      const own = domain && domainOf(p.url).includes(domain);
      found.push({ kind, text: text.slice(0, 160), url: p.url, own });
    }
  }
  // The store's own pages first, then one of each kind
  found.sort((x, y) => (y.own - x.own));
  const perKind = {};
  const best = found.filter((f) => (perKind[f.kind] = (perKind[f.kind] || 0) + 1) <= 2).slice(0, 8);
  const q = (t) => `https://search.brave.com/search?q=${encodeURIComponent(t)}`;
  const fallbacks = [
    { kind: "Cashback", text: `Check cashback portals (Rakuten, TopCashback, Capital One Shopping) for ${store}`, url: q(`${store} cashback rakuten topcashback`) },
    { kind: "Discounted gift card", text: `Buy a ${store} gift card below face value (CardCash, Raise)`, url: q(`${store} discounted gift card cardcash raise`) },
    { kind: "Email signup", text: `Sign up for ${store}'s emails; most stores send a welcome code`, url: domain ? `https://${domain}` : q(`${store} newsletter discount`) },
    { kind: "Student / military / healthcare", text: `Verified-ID discounts (UNiDAYS, Student Beans, ID.me, GovX) for ${store}`, url: q(`${store} student military discount unidays id.me`) },
    { kind: "Abandoned cart", text: "Sign in, leave items in your cart for a day or two; many stores email a discount", url: null },
    { kind: "Price match", text: `Check whether ${store} price-matches or adjusts prices after a drop`, url: q(`${store} price match policy price adjustment`) },
  ];
  const kinds = new Set(best.map((b) => b.kind));
  return [...best, ...fallbacks.filter((f) => !kinds.has(f.kind)).map((f) => ({ ...f, generic: true }))];
}

// fc = { coupons(site, name), searchMany(queries) }. mode "quick" = feed + 3 searches; "deep" = full loop.
export async function hunt({ store, site, item, mode = "quick", minConf = 70, exhaustive = true, fc, memory, onProgress = () => {} }) {
  const today = todayNum();
  const pages = new Map(), seenQ = new Set(), corroborated = new Set();
  const run = async (qs) => {
    const k = (q) => (typeof q === "string" ? q : JSON.stringify(q));
    qs = qs.filter((q) => !seenQ.has(k(q))); qs.forEach((q) => seenQ.add(k(q)));
    for (const p of await fc.searchMany(qs, () => onProgress(`Read ${pages.size} pages…`))) if (!pages.has(p.url)) pages.set(p.url, p);
  };
  onProgress("Checking coupon feeds (Honey, DealNews, …)");
  let feed = feedMentions(await fc.coupons(site || store, site ? store : null));
  const rounds = mode === "deep" ? 3 : 1;
  onProgress("Searching the web…");
  await run(mode === "deep" ? baseQueries(store, item) : baseQueries(store, item).slice(0, item ? 4 : 3));
  let ranked = [];
  for (let r = 1; r <= rounds; r++) {
    const mentions = [...feed, ...[...pages.values()].flatMap((p) => extract(p, store, today))];
    ranked = score(aggregate(mentions), store, memory, site, today);
    const best = ranked[0]?.confidence || 0;
    onProgress(`Round ${r}: ${pages.size} pages, ${ranked.length} codes, best ${best.toFixed(0)}%`);
    if (r === rounds || (best >= minConf && r > 1)) break;
    // Deep step: search each promising code by name for independent confirmations; broaden if nothing is good yet.
    const top = ranked.slice(0, 8).map((c) => c.code).filter((c) => !corroborated.has(c));
    top.forEach((c) => corroborated.add(c));
    const qs = [...top.map((c) => `"${c}" ${store}`), ...(best < minConf ? broadenQueries(store, item) : [])];
    if (!qs.length) break;
    onProgress(`Round ${r + 1}: corroborating ${top.length} codes…`);
    await run(qs);
  }
  // Tier 3: nothing solid yet, so sweep everything: every coupon site, the store's own pages and emails,
  // creator/podcast codes, social posts, plus the full coupon-feed lookup.
  let swept = false;
  if (mode === "deep" && exhaustive && (ranked[0]?.confidence || 0) < minConf) {
    swept = true;
    onProgress("No solid code yet. Sweeping every source…");
    const more = feedMentions(await fc.coupons(site || store, site ? store : null, { resolve_stores: true, include_expired: false, max_credits: 40 }));
    const have = new Set(feed.map((m) => m.code + "|" + m.domain));
    feed = [...feed, ...more.filter((m) => !have.has(m.code + "|" + m.domain))];
    if (site && fc.scrape) { const home = await fc.scrape(`https://${site}`); if (home) pages.set(home.url, home); }
    await run(exhaustiveQueries(store, site, item));
    const fresh = ranked.slice(0, 6).map((c) => c.code).filter((c) => !corroborated.has(c));
    if (fresh.length) await run(fresh.map((c) => `"${c}" ${store}`));
    ranked = score(aggregate([...feed, ...[...pages.values()].flatMap((p) => extract(p, store, today))]), store, memory, site, today);
    onProgress(`Sweep: ${pages.size} pages, ${ranked.length} codes`);
  }
  const savings = findSavings([...pages.values()], store, site);
  return { ranked, savings, swept, pages: pages.size, feedCodes: new Set(feed.map((m) => m.code)).size };
}
