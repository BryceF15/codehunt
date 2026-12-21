import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import * as h from "../lib/hunt.js";
const { FEED, REDDIT } = JSON.parse(fs.readFileSync(new URL("./fixtures.json", import.meta.url)));
const T = h.dayNum(2026, 12, 20);
const page = { url: "https://www.reddit.com/r/x/1", markdown: REDDIT };
const rank = (mem) => Object.fromEntries(h.score(h.aggregate([...h.feedMentions(FEED), ...h.extract(page, "Allbirds", T)]), "Allbirds", mem, "allbirds.com", T).map((r) => [r.code, r]));

test("extraction filters noise", () => {
  const c = new Set(h.extract(page, "Allbirds", T).map((m) => m.code));
  for (const k of ["DEAL16", "SUMMER20", "FLOCK25", "SUNTASHA"]) assert.ok(c.has(k), k);
  for (const k of ["ABC123XYZ", "1080P", "4K", "ANYONE", "SUNTASHASUNTASHA", "ALLBIRDS"]) assert.ok(!c.has(k), k);
});
test("ranking", () => {
  const r = rank({});
  assert.ok(!r.STAFF40XY);
  assert.match(r.FLOCK25.flags.join(), /expired/);
  assert.ok(r["1DESC9V7CBR6"].confidence > 85);
  assert.equal(r.DEAL16.sources, 2); assert.ok(r.DEAL16.confidence > r.WELCOME10.confidence);
  assert.ok(r.SUMMER20.confidence < 30 && r.FLOCK25.confidence < 20);
});
test("dates", () => assert.deepEqual(h.parseDates("posted 3 days ago, expires Dec 31, 2026", T),
  [{ d: h.dayNum(2026, 12, 17), exp: false }, { d: h.dayNum(2026, 12, 31), exp: true }]));
test("learning", () => {
  const mem = { stats: { "reddit.com": { good: 0, bad: 3 } }, outcomes: [{ store: "allbirds", code: "SUMMER20", outcome: "failed", ts: Date.now() }] };
  assert.match(rank(mem).SUMMER20.flags.join(), /failed/);
  assert.ok(rank(mem).DEAL16.confidence <= rank({}).DEAL16.confidence);
});
test("hunt loop with fake backend", async () => {
  const fc = { coupons: async () => FEED, searchMany: async (qs) => qs.map((q, i) => ({ url: `https://www.reddit.com/r/x/${q.length}${i}`, markdown: REDDIT })) };
  const { ranked } = await h.hunt({ store: "Allbirds", site: "allbirds.com", mode: "deep", fc, memory: {} });
  assert.ok(["DEAL16", "1DESC9V7CBR6"].includes(ranked[0].code));
});

test("escalates to a full sweep only when nothing solid is found", async () => {
  const calls = [];
  const fc = (hit) => ({
    coupons: async (_s, _n, extra) => { calls.push(["feed", extra]); return []; },
    scrape: async (u) => { calls.push(["scrape", u]); return { url: u, markdown: "Free shipping on orders over $75" }; },
    searchMany: async (qs) => { calls.push(...qs.map((q) => ["q", q]));
      // the only place the code exists: an archived store email
      return qs.filter((q) => hit && JSON.stringify(q).includes("milled")).map(() => ({ url: "https://milled.com/demoshop/holiday",
        markdown: "Holiday sale! Use code SNOWDAY25 for 25% off sitewide. Ends Dec 31, 2026" })); },
  });
  const r = await h.hunt({ store: "Demo Shop", site: "demoshop.com", mode: "deep", fc: fc(true), memory: {} });
  assert.ok(r.swept);
  assert.equal(r.ranked[0].code, "SNOWDAY25");
  assert.ok(calls.some((c) => c[0] === "q" && typeof c[1] === "object" && c[1].includeDomains?.length > 10), "coupon-site sweep");
  assert.ok(calls.some((c) => c[0] === "feed" && c[1]?.resolve_stores), "full feed lookup");
  assert.ok(calls.some((c) => c[0] === "scrape" && c[1] === "https://demoshop.com"), "homepage banner");
  // never comes back empty-handed: real offers found plus generic fallbacks
  assert.ok(r.savings.some((s) => s.kind === "Free shipping" && !s.generic));
  assert.ok(r.savings.length >= 5);

  calls.length = 0; // a strong code from the feed means no expensive sweep
  const strong = { coupons: async () => FEED, scrape: async () => null, searchMany: async (qs) => qs.map((q, i) => ({ url: `https://www.reddit.com/r/x/${i}${q.length}`, markdown: REDDIT })) };
  const r2 = await h.hunt({ store: "Allbirds", site: "allbirds.com", mode: "deep", fc: strong, memory: {} });
  assert.ok(!r2.swept);
});

test("savings extraction reads real offer phrasing", () => {
  const pages = [{ url: "https://www.demoshop.com/", markdown: "Join our newsletter and get 15% off your first order\nStudents get 20% off with UNiDAYS" },
                 { url: "https://www.rakuten.com/demoshop", markdown: "Earn up to 8% Cash Back at Demo Shop" }];
  const s = h.findSavings(pages, "Demo Shop", "demoshop.com");
  const kinds = s.filter((x) => !x.generic).map((x) => x.kind);
  for (const k of ["Email signup", "Student / military / healthcare", "Cashback"]) assert.ok(kinds.includes(k), k);
  assert.ok(s.find((x) => x.kind === "Email signup").own);
});

test("real pages: Brooklinen homepage + archived emails (Dec 2026)", () => {
  const pages = JSON.parse(fs.readFileSync(new URL("./real-brooklinen.json", import.meta.url)));
  const ms = pages.flatMap((p) => h.extract(p, "Brooklinen", T));
  const r = Object.fromEntries(h.score(h.aggregate(ms), "Brooklinen", {}, "brooklinen.com", T).map((x) => [x.code, x]));
  assert.ok(r.BFCM26 && r["15-627820"], "both email codes found");
  assert.ok(!r["15-627820"].flags.some((f) => f.startsWith("expired")), "re-sent after old expiry");
  assert.deepEqual(h.parseDates("Offer expires 11:59pm EST on 11/13/2025.", T), [{ d: h.dayNum(2025, 11, 13), exp: true }]);
  const sv = h.findSavings(pages, "Brooklinen", "brooklinen.com").filter((x) => !x.generic).map((x) => x.kind);
  assert.ok(sv.includes("Free shipping") && sv.includes("Bundle / sale"));
  for (const [t, want] of [["call 555-1234 code", []], ["code 2026-12-20", []], ["use code: SAVE-20", ["SAVE-20"]], ["code - WINTER15", ["WINTER15"]]])
    assert.deepEqual(h.extract({ url: "https://x.com/a", markdown: t }, "X", T).map((m) => m.code), want, t);
});
