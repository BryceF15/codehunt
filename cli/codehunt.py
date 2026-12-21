#!/usr/bin/env python3
"""codehunt: find discount codes that actually work.

Pipeline: search -> scrape -> extract -> aggregate -> score -> corroborate (loop) -> verify -> learn.
"""
import argparse, json, math, os, random, re, sqlite3, sys, time
import datetime as dt
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

DB_PATH = os.path.expanduser(os.environ.get("CODEHUNT_DB", "~/.codehunt/codehunt.db"))
FC_URL = "https://api.firecrawl.dev/v2"

# ---------------------------------------------------------------- sources

AGGREGATORS = {
    "retailmenot.com", "couponfollow.com", "knoji.com", "dealspotr.com", "wethrift.com",
    "coupons.com", "groupon.com", "savings.com", "couponbirds.com", "hotdeals.com",
    "dontpayfull.com", "couponcabin.com", "joinhoney.com", "capitaloneshopping.com",
    "simplycodes.com", "couponchief.com", "promopro.com", "goodshop.com", "couponbind.com",
    "wethrift.com", "dealdrop.com", "promocodes.com", "offers.com", "couponupto.com",
}
FEEDS = {"joinhoney.com": 1.5, "dealnews.com": 1.1, "dealsea.com": 1.0, "promocodes.com": 0.6,
         "coupons.com": 0.6, "savings.com": 0.6, "hotukdeals.com": 1.1, "mydealz.de": 1.1, "ozbargain.com.au": 1.1}
COMMUNITY = {"reddit.com": 1.0, "slickdeals.net": 1.2, "x.com": 0.7, "twitter.com": 0.7,
             "instagram.com": 0.7, "youtube.com": 0.7, "tiktok.com": 0.6, "facebook.com": 0.6}


def domain_of(url):
    d = urlparse(url).netloc.lower()
    d = re.sub(r"^(www|m|old|new|amp)\.", "", d)
    return d


def base_weight(dom, store_slug, site=None):
    if (site and site in dom) or (store_slug and store_slug in dom.replace("-", "")):
        return 2.0  # the store's own site/banner is the best source
    for k, w in {**FEEDS, **COMMUNITY}.items():
        if dom.endswith(k):
            return w
    if any(dom.endswith(a) for a in AGGREGATORS):
        return 0.6  # aggregators repost dead codes forever
    return 0.8


# ---------------------------------------------------------------- queries

def base_queries(store, item=None):
    m = dt.date.today().strftime("%B %Y")
    s = store
    q = [f"{s} promo code {m}", f"{s} discount code that works", f"{s} coupon code reddit",
         f"site:reddit.com {s} promo code", f"site:slickdeals.net {s}", f"{s} first order discount code",
         f"{s} student discount code", f"{s} influencer code", f"{s} newsletter signup discount"]
    if item:
        q = [f"{item} {s} promo code", f"{item} discount code {m}"] + q
    return q


def broaden_queries(store, item=None):
    s = store
    q = [f"{s} code worked today", f"{s} voucher code", f"{s} promo code twitter",
         f"{s} free shipping code", f"{s} coupon code {dt.date.today().year}"]
    if item:
        q.append(f"{item} coupon")
    return q


# ---------------------------------------------------------------- firecrawl

class Firecrawl:
    def __init__(self, key=None, per_query=6):
        import requests
        self.s = requests.Session()
        self.key = key or os.environ.get("FIRECRAWL_API_KEY")
        if not self.key:
            sys.exit("Set FIRECRAWL_API_KEY (https://firecrawl.dev).")
        self.s.headers["Authorization"] = f"Bearer {self.key}"
        self.per_query = per_query

    def _post(self, path, body, tries=3):
        for i in range(tries):
            r = self.s.post(FC_URL + path, json=body, timeout=120)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(2 * (i + 1)); continue
            r.raise_for_status()
            return r.json()
        r.raise_for_status()

    def search(self, query):
        body = {"query": query, "limit": self.per_query,
                "scrapeOptions": {"formats": ["markdown"], "onlyMainContent": True}}
        try:
            data = self._post("/search", body).get("data", [])
        except Exception as e:
            print(f"  ! search failed: {query!r}: {e}", file=sys.stderr); return []
        rows = data.get("web", []) if isinstance(data, dict) else data
        out = []
        for r in rows:
            md = r.get("markdown") or r.get("description") or ""
            if r.get("url"):
                out.append({"url": r["url"], "title": r.get("title", ""), "markdown": md})
        return out

    def scrape(self, url):
        try:
            d = self._post("/scrape", {"url": url, "formats": ["markdown"]}).get("data", {})
            return {"url": url, "title": d.get("metadata", {}).get("title", ""), "markdown": d.get("markdown", "")}
        except Exception as e:
            print(f"  ! scrape failed: {url}: {e}", file=sys.stderr); return None

    def coupons(self, store, store_name=None, max_credits=25):
        """Structured feed: Honey, Promocodes, Coupons.com, Savings, DealSea, DealNews merged."""
        call = {"provider": "firecrawl", "capability": "coupon-waterfall",
                "options": {"store": store, "mode": "merge", "max_credits": max_credits,
                            **({"store_name": store_name} if store_name else {})}}
        try:
            res = self._post("/scrape", {"alexandria": call})["data"]["alexandria"][0]
            return res.get("data", {}).get("coupons", [])
        except Exception as e:
            print(f"  ! coupon feed failed: {e}", file=sys.stderr); return []

    def search_many(self, queries, workers=4):
        with ThreadPoolExecutor(workers) as ex:
            return [p for res in ex.map(self.search, queries) for p in res]


# ---------------------------------------------------------------- extraction

STOP = set("""CODE CODES PROMO COUPON COUPONS DISCOUNT DISCOUNTS VOUCHER FREE SHIPPING OFFER OFFERS SALE DEAL DEALS
SAVE SAVINGS HTTPS HTTP HTML JSON USD CAD EUR GBP FAQ SKU PDF NONE NULL TRUE FALSE EXPIRED VERIFIED WORKING WORKS
TODAY CLICK HERE ORDER ORDERS SHOP STORE ONLINE CHECKOUT APPLY ENTER BELOW ABOVE REVEAL SHOW COPY COPIED GET
JANUARY FEBRUARY MARCH APRIL JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER BLACK FRIDAY CYBER MONDAY
EDIT REPLY SHARE REPORT DELETED REMOVED UPVOTE LOGIN SIGNUP EMAIL TERMS USA NEW BEST TOP LAST UPDATED STUDENT
STUDENTS MILITARY REDDIT TWITTER INSTAGRAM TIKTOK YOUTUBE ANSWER POSTED THANKS PLEASE ANYONE DOES WORK SITE""".split())

TRIGGER = re.compile(r"\b(promo|coupon|discount|voucher|code|codes|checkout|apply|enter|use)\b", re.I)
AFTER_CODE = re.compile(
    r"\b(?:promo|coupon|discount|voucher|referral)?\s*codes?\s*(?:is|was|:|-|–|=|of)?\s*[\"'`*\[\(“‘]*\s*"
    r"([A-Za-z0-9][A-Za-z0-9-]{2,24})", re.I)
CAPS = re.compile(r"(?<![A-Za-z0-9/@.#_=?&%-])([A-Z0-9][A-Z0-9-]{3,24})(?![A-Za-z0-9/@._=-])")

DISCOUNT = re.compile(r"(\d{1,2})\s?%\s?off|\$\s?(\d{1,4})\s?off|£\s?(\d{1,4})\s?off|free\s+shipping|bogo|buy one get one", re.I)
POS = re.compile(r"\b(worked|works|working|verified|confirmed|success(?:ful(?:ly)?)?|still valid|just used|valid today|legit)\b", re.I)
NEG = re.compile(r"\b(expired|didn'?t work|doesn'?t work|does not work|did not work|not working|invalid|no longer|dead|ended|not valid|isn'?t valid)\b", re.I)
# Leaked internal codes are not ours to use; one-shot personal codes won't work for others.
RESTRICTED = re.compile(r"\b(employee|staff|internal|associate discount|partner only|single[- ]use|one[- ]time use|unique code|personal code)\b", re.I)
USED = re.compile(r"used\s+([\d,]+)\s+times", re.I)

MON = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
DATE = re.compile(
    r"\b(?P<mon>jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(?P<d>\d{1,2})(?:st|nd|rd|th)?,?\s+(?P<y>20\d\d)\b"
    r"|\b(?P<iy>20\d\d)-(?P<im>\d\d)-(?P<id>\d\d)\b"
    r"|\b(?P<us_m>\d{1,2})/(?P<us_d>\d{1,2})/(?P<us_y>20\d\d|\d\d)\b"
    r"|\b(?P<n>\d+)\s+(?P<unit>hour|day|week|month|year)s?\s+ago\b"
    r"|\b(?P<rel>today|yesterday)\b", re.I)
EXPIRY_LEAD = re.compile(r"(expir\w*|ends?|valid (?:until|through|thru)|good (?:until|through)|exp\.?)\s*(?:on|:)?\s*$", re.I)


def parse_dates(text, today):
    """Yield (date, is_expiry) for each date in text."""
    for m in DATE.finditer(text):
        g = m.groupdict()
        try:
            if g["mon"]:
                d = dt.date(int(g["y"]), MON[g["mon"][:3].lower()], int(g["d"]))
            elif g["iy"]:
                d = dt.date(int(g["iy"]), int(g["im"]), int(g["id"]))
            elif g["us_m"]:
                y = int(g["us_y"]); y = y + 2000 if y < 100 else y
                d = dt.date(y, int(g["us_m"]), int(g["us_d"]))
            elif g["n"]:
                days = {"hour": 0, "day": 1, "week": 7, "month": 30, "year": 365}[g["unit"].lower()] * int(g["n"])
                d = today - dt.timedelta(days=days)
            else:
                d = today if g["rel"].lower() == "today" else today - dt.timedelta(days=1)
        except ValueError:
            continue
        lead = text[max(0, m.start() - 25):m.start()]
        yield d, bool(EXPIRY_LEAD.search(lead))


def feed_mentions(coupons, today):
    """Turn coupon-waterfall records into the same mention dicts the web extractor makes."""
    out = []
    for c in coupons:
        if c.get("likely_personal"):
            continue
        for s in c.get("sources") or [{}]:
            lw = (s.get("last_worked_at") or c.get("last_worked_at") or "")[:10] or None
            exp = (s.get("expires_at") or c.get("expires_at") or "")[:10] or None
            ver = s.get("verified", c.get("verified"))
            prov = s.get("provider", "feed")
            out.append({
                "code": c["code"].upper(), "url": s.get("url") or prov,
                "domain": prov.replace("-com-au", ".com.au").replace("-com", ".com").replace("-de", ".de"),
                "pos": (2 if ver else 0) + (2 if lw else 0), "neg": 1 if ver is False and not lw else 0,
                "restricted": False, "newest": lw, "expires": exp,
                "discount": c.get("discount") or c.get("description"),
                "used": (s.get("signals") or {}).get("uses", 0),
                "context": c.get("description") or c.get("title") or "",
            })
    return out


def undouble(t):
    # rendered "copy code" widgets often duplicate the text: SUNTASHASUNTASHA
    h = len(t) // 2
    return t[:h] if len(t) % 2 == 0 and h >= 4 and t[:h] == t[h:] else t


def plausible(tok, store_words):
    t = tok.upper().strip("-")
    if not 4 <= len(t) <= 24 or t in STOP or t in store_words:
        return False
    if not re.search(r"[A-Z]", t) or t.count("-") > 2:
        return False
    if re.fullmatch(r"[A-Z]+", t) and len(t) < 5:
        return False  # short pure words are usually prose
    if re.fullmatch(r"(?:\d+(?:ST|ND|RD|TH|PM|AM|GB|TB|MB|MM|CM|KG|LB|OZ|K|X|P))", t):
        return False  # 20TH, 4K, 1080P...
    if re.fullmatch(r"[0-9A-F]{16,}", t):
        return False  # hashes/ids
    return True


def extract(page, store, today):
    """Return list of mention dicts from one page."""
    md = page.get("markdown") or ""
    if not md:
        return []
    store_words = {w.upper() for w in re.findall(r"[A-Za-z0-9]+", store)} | {re.sub(r"\W", "", store).upper()}
    found = {}
    for m in AFTER_CODE.finditer(md):
        tok = m.group(1)
        if (tok.isupper() or re.search(r"\d", tok) or md[m.start(1) - 1:m.start(1)] in "`*\"'“‘") and plausible(tok, store_words):
            found.setdefault(undouble(tok.upper()), m.start(1))
    for m in CAPS.finditer(md):
        tok = undouble(m.group(1))
        if plausible(tok, store_words) and TRIGGER.search(md[max(0, m.start() - 120):m.end() + 60]):
            if re.search(r"\d", tok) or len(tok) >= 6:
                found.setdefault(tok.upper(), m.start())
    out = []
    for code, pos in found.items():
        ctx = md[max(0, pos - 220):pos + 260]  # wide: catches post timestamps
        a = md.rfind("\n", max(0, pos - 220), pos) + 1
        b = md.find("\n", pos); b = b if 0 <= b < pos + 260 else pos + 260
        line = md[a:b]                          # narrow: sentiment belongs to its own line
        dates = list(parse_dates(ctx, today))
        seen = [d for d, exp in dates if not exp and d <= today]
        expiries = [d for d, exp in parse_dates(line, today) if exp]
        disc = DISCOUNT.search(line)
        used = USED.search(ctx)
        out.append({
            "code": code, "url": page["url"], "domain": domain_of(page["url"]),
            "pos": len(POS.findall(line)), "neg": len(NEG.findall(line)),
            "restricted": bool(RESTRICTED.search(line)),
            "newest": max(seen).isoformat() if seen else None,
            "expires": max(expiries).isoformat() if expiries else None,
            "discount": disc.group(0) if disc else None,
            "used": int(used.group(1).replace(",", "")) if used else 0,
            "context": re.sub(r"\s+", " ", line).strip()[:240],
        })
    return out


# ---------------------------------------------------------------- scoring

def sigmoid(z):
    return 1 / (1 + math.exp(-z))


def aggregate(mentions):
    by = defaultdict(list)
    for m in mentions:
        by[m["code"]].append(m)
    return by


def score(by_code, store, db, site=None, today=None):
    today = today or dt.date.today()
    slug = re.sub(r"\W", "", store.lower())
    rel = db.reliability() if db else {}
    failed = db.reported(store, "failed") if db else set()
    worked = db.reported(store, "worked") if db else set()
    ranked = []
    for code, ms in by_code.items():
        dom_w = {}
        for m in ms:
            w = base_weight(m["domain"], slug, site) * rel.get(m["domain"], 1.0)
            dom_w[m["domain"]] = max(dom_w.get(m["domain"], 0), w)
        mass = sum(dom_w.values())
        pos = sum(m["pos"] for m in ms); neg = sum(m["neg"] for m in ms)
        newest = max((m["newest"] for m in ms if m["newest"]), default=None)
        expires = max((m["expires"] for m in ms if m["expires"]), default=None)
        age = (today - dt.date.fromisoformat(newest)).days if newest else None
        fresh = math.exp(-age / 60) if age is not None else 0.3
        expired = bool(expires and dt.date.fromisoformat(expires) < today)
        live_expiry = bool(expires and not expired)
        restricted = sum(m["restricted"] for m in ms) > len(ms) / 2
        disc = next((m["discount"] for m in ms if m["discount"]), None)
        z = (-2.2 + 1.6 * math.log1p(mass) + 0.7 * min(pos, 4) - 1.1 * min(neg, 4) + 1.6 * fresh
             + 0.4 * bool(disc) + 0.6 * live_expiry - 3.0 * expired
             + 0.3 * math.log1p(max(m["used"] for m in ms) / 50))
        conf = 100 * sigmoid(z)
        flags = []
        if code in worked: conf = max(conf, 95); flags.append("you-verified")
        if code in failed: conf *= 0.15; flags.append("you-reported-failed")
        if expired: flags.append(f"expired {expires}")
        if restricted: flags.append("restricted")
        ranked.append({"code": code, "confidence": round(conf, 1), "discount": disc,
                       "sources": len(dom_w), "domains": sorted(dom_w), "newest_mention": newest,
                       "expires": expires, "pos": pos, "neg": neg, "flags": flags,
                       "urls": sorted({m["url"] for m in ms})[:5],
                       "context": max(ms, key=lambda m: m["pos"] - m["neg"])["context"]})
    ranked = [r for r in ranked if "restricted" not in r["flags"]]
    return sorted(ranked, key=lambda r: -r["confidence"])


# ---------------------------------------------------------------- memory

class DB:
    def __init__(self, path=DB_PATH):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.c = sqlite3.connect(path)
        self.c.executescript("""
        CREATE TABLE IF NOT EXISTS candidates(store TEXT, code TEXT, domains TEXT, ts TEXT, PRIMARY KEY(store, code));
        CREATE TABLE IF NOT EXISTS outcomes(store TEXT, code TEXT, outcome TEXT, ts TEXT);
        CREATE TABLE IF NOT EXISTS domain_stats(domain TEXT PRIMARY KEY, good INT DEFAULT 0, bad INT DEFAULT 0);""")

    def save_candidates(self, store, ranked):
        now = dt.datetime.now().isoformat()
        self.c.executemany("INSERT OR REPLACE INTO candidates VALUES(?,?,?,?)",
                           [(store.lower(), r["code"], json.dumps(r["domains"]), now) for r in ranked])
        self.c.commit()

    def report(self, store, code, outcome):
        code, store = code.upper(), store.lower()
        self.c.execute("INSERT INTO outcomes VALUES(?,?,?,?)", (store, code, outcome, dt.datetime.now().isoformat()))
        row = self.c.execute("SELECT domains FROM candidates WHERE store=? AND code=?", (store, code)).fetchone()
        col = "good" if outcome == "worked" else "bad"
        for d in json.loads(row[0]) if row else []:
            self.c.execute(f"INSERT INTO domain_stats(domain,{col}) VALUES(?,1) "
                           f"ON CONFLICT(domain) DO UPDATE SET {col}={col}+1", (d,))
        self.c.commit()

    def reliability(self):
        # Beta(1,1) posterior mean, rescaled so an unknown domain = 1.0
        return {d: 2 * (g + 1) / (g + b + 2) for d, g, b in self.c.execute("SELECT * FROM domain_stats")}

    def reported(self, store, outcome, days=30):
        cut = (dt.datetime.now() - dt.timedelta(days=days)).isoformat()
        return {r[0] for r in self.c.execute(
            "SELECT code FROM outcomes WHERE store=? AND outcome=? AND ts>?", (store.lower(), outcome, cut))}


# ---------------------------------------------------------------- the hunt

def hunt(store, item=None, site=None, rounds=3, min_conf=70, fc=None, db=None, log=print):
    today = dt.date.today()
    pages, seen_q, corroborated = {}, set(), set()

    def run(queries, urls=()):
        queries = [q for q in queries if q not in seen_q]
        seen_q.update(queries)
        log(f"  searching {len(queries)} queries" + (f" + {len(urls)} pages" if urls else ""))
        for p in fc.search_many(queries):
            pages.setdefault(p["url"], p)
        for u in urls:
            if u not in pages and (p := fc.scrape(u)):
                pages[u] = p

    own = [f"https://{site}", f"https://{site}/pages/discounts", f"https://{site}/pages/student-discount"] if site else []
    log("  asking coupon feeds (Honey, DealNews, ...)")
    feed = feed_mentions(fc.coupons(site or store, store if site else None), today)
    run(base_queries(store, item), own)
    ranked = []
    for r in range(1, rounds + 1):
        mentions = feed + [m for p in pages.values() for m in extract(p, store, today)]
        ranked = score(aggregate(mentions), store, db, site, today)
        best = ranked[0]["confidence"] if ranked else 0
        log(f"round {r}: {len(pages)} pages, {len(ranked)} candidates, best {best:.0f}%")
        if r == rounds or (best >= min_conf and r > 1):
            break
        # Deep step: hunt each promising code by name to get independent confirmations,
        # and broaden the search if nothing good has turned up yet.
        top = [c["code"] for c in ranked[:8] if c["code"] not in corroborated]
        corroborated.update(top)
        qs = [f'"{c}" {store}' for c in top]
        if best < min_conf:
            qs += broaden_queries(store, item)
        if not qs:
            break
        run(qs)
    if db:
        db.save_candidates(store, ranked)
    return ranked


# ---------------------------------------------------------------- output

def show(ranked, n=15):
    if not ranked:
        print("No candidate codes found."); return
    print(f"\n{'#':>2}  {'CODE':<18}{'CONF':>6}  {'SRC':>3}  {'DISCOUNT':<16}{'LAST SEEN':<12}FLAGS")
    for i, r in enumerate(ranked[:n], 1):
        print(f"{i:>2}  {r['code']:<18}{r['confidence']:>5.0f}%  {r['sources']:>3}  {(r['discount'] or '-')[:15]:<16}"
              f"{(r['newest_mention'] or '-'):<12}{', '.join(r['flags'])}")
    print("\nReport results to tune source trust:  codehunt report <store> <CODE> worked|failed")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="codehunt", description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("find", help="hunt for codes")
    f.add_argument("store"); f.add_argument("--item"); f.add_argument("--site", help="store domain, e.g. nike.com")
    f.add_argument("--rounds", type=int, default=3); f.add_argument("--min-conf", type=float, default=70)
    f.add_argument("--per-query", type=int, default=6, help="results scraped per query (credit cost)")
    f.add_argument("--json"); f.add_argument("--top", type=int, default=15)
    rp = sub.add_parser("report", help="record whether a code worked")
    rp.add_argument("store"); rp.add_argument("code"); rp.add_argument("outcome", choices=["worked", "failed"])
    v = sub.add_parser("verify", help="test top codes in a real checkout (Playwright)")
    v.add_argument("store"); v.add_argument("cart_url"); v.add_argument("--top", type=int, default=8)
    v.add_argument("--config", help="JSON with css selectors: input, apply, remove, total"); v.add_argument("--codes", nargs="*")
    o = sub.add_parser("offline", help="score pre-fetched pages (JSON list of {url, markdown})")
    o.add_argument("pages"); o.add_argument("store"); o.add_argument("--site")
    a = ap.parse_args(argv)
    db = DB()

    if a.cmd == "find":
        ranked = hunt(a.store, a.item, a.site, a.rounds, a.min_conf, Firecrawl(per_query=a.per_query), db)
        show(ranked, a.top)
        if a.json:
            json.dump(ranked, open(a.json, "w"), indent=2)
    elif a.cmd == "report":
        db.report(a.store, a.code, a.outcome); print("recorded.")
    elif a.cmd == "offline":
        pages = json.load(open(a.pages))
        today = dt.date.today()
        ranked = score(aggregate([m for p in pages for m in extract(p, a.store, today)]), a.store, db, a.site)
        db.save_candidates(a.store, ranked); show(ranked)
    elif a.cmd == "verify":
        from verify import verify_codes
        codes = a.codes or [r[0] for r in db.c.execute(
            "SELECT code FROM candidates WHERE store=? ORDER BY ts DESC", (a.store.lower(),))]
        failed = db.reported(a.store, "failed")
        codes = [c.upper() for c in codes if c.upper() not in failed][:a.top]
        cfg = json.load(open(a.config)) if a.config else {}
        for code, outcome, note in verify_codes(a.cart_url, codes, cfg):
            print(f"{code:<18}{outcome:<9}{note}")
            if outcome in ("worked", "failed"):
                db.report(a.store, code, outcome)


if __name__ == "__main__":
    main()
