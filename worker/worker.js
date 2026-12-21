// codehunt relay: forwards the app's two Firecrawl calls, adding your API key server-side.
// Secrets (set with wrangler): FIRECRAWL_API_KEY, RELAY_TOKEN. Optional var: ALLOWED_ORIGIN.
const ALLOWED_PATHS = new Set(["/v2/search", "/v2/scrape"]);
const MAX_BODY = 20_000;

function cors(env, origin) {
  const allow = env.ALLOWED_ORIGIN || "*";
  return {
    "Access-Control-Allow-Origin": allow === "*" ? "*" : (origin === allow ? allow : "null"),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Codehunt-Token, x-request-id",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

// constant-time compare, so the passphrase can't be guessed byte by byte from timing
function same(a, b) {
  const x = new TextEncoder().encode(a || ""), y = new TextEncoder().encode(b || "");
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const h = cors(env, origin);
    const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...h, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const path = new URL(req.url).pathname;
    if (req.method !== "POST" || !ALLOWED_PATHS.has(path)) return json(404, { error: "not found" });
    if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== "*" && origin !== env.ALLOWED_ORIGIN) return json(403, { error: "origin not allowed" });
    if (!env.RELAY_TOKEN || !same(req.headers.get("X-Codehunt-Token"), env.RELAY_TOKEN)) return json(401, { error: "bad passphrase" });

    const body = await req.text();
    if (body.length > MAX_BODY) return json(413, { error: "request too large" });
    let parsed;
    try { parsed = JSON.parse(body); } catch { return json(400, { error: "bad json" }); }
    // only the coupon feed may run through the relay as a data tool; no other paid providers
    if (path === "/v2/scrape" && parsed.alexandria) {
      const calls = [].concat(parsed.alexandria);
      if (calls.some((c) => c.provider !== "firecrawl" || c.capability !== "coupon-waterfall")) return json(403, { error: "tool not allowed" });
    }

    const fwd = { Authorization: `Bearer ${env.FIRECRAWL_API_KEY}`, "Content-Type": "application/json" };
    const rid = req.headers.get("x-request-id");
    if (rid) fwd["x-request-id"] = rid;
    const r = await fetch("https://api.firecrawl.dev" + path, { method: "POST", headers: fwd, body });
    const out = new Headers(h);
    out.set("Content-Type", r.headers.get("Content-Type") || "application/json");
    if (r.headers.get("retry-after")) out.set("Retry-After", r.headers.get("retry-after"));
    return new Response(r.body, { status: r.status, headers: out });
  },
};
