import test from "node:test"; import assert from "node:assert/strict";
import w from "./worker.js";
const env = { FIRECRAWL_API_KEY: "fc-secret", RELAY_TOKEN: "pass123", ALLOWED_ORIGIN: "https://me.github.io" };
let sent;
globalThis.fetch = async (url, opts) => { sent = { url, ...opts }; return new Response('{"success":true}', { status: 200, headers: { "Content-Type": "application/json" } }); };
const call = (path, { token = "pass123", origin = "https://me.github.io", body = '{"query":"x"}', method = "POST" } = {}) =>
  w.fetch(new Request("https://relay.dev" + path, { method, body: method === "POST" ? body : undefined,
    headers: { Origin: origin, "X-Codehunt-Token": token, "Content-Type": "application/json", "x-request-id": "r1" } }), env);

test("forwards search with the key added server-side", async () => {
  const r = await call("/v2/search");
  assert.equal(r.status, 200);
  assert.equal(sent.url, "https://api.firecrawl.dev/v2/search");
  assert.equal(sent.headers.Authorization, "Bearer fc-secret");
  assert.equal(sent.headers["x-request-id"], "r1");
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://me.github.io");
});
test("rejects wrong passphrase, other origins, other paths, other paid tools", async () => {
  sent = null;
  assert.equal((await call("/v2/search", { token: "nope" })).status, 401);
  assert.equal((await call("/v2/search", { origin: "https://evil.example" })).status, 403);
  assert.equal((await call("/v2/crawl")).status, 404);
  assert.equal((await call("/v2/scrape", { body: JSON.stringify({ alexandria: { provider: "apollo", capability: "people/match" } }) })).status, 403);
  assert.equal(sent, null, "nothing reached Firecrawl");
  assert.equal((await call("/v2/scrape", { body: JSON.stringify({ alexandria: { provider: "firecrawl", capability: "coupon-waterfall", options: {} } }) })).status, 200);
});
test("CORS preflight", async () => {
  const r = await w.fetch(new Request("https://relay.dev/v2/search", { method: "OPTIONS", headers: { Origin: "https://me.github.io" } }), env);
  assert.equal(r.status, 204);
  assert.match(r.headers.get("Access-Control-Allow-Headers"), /X-Codehunt-Token/);
});
