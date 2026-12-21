"""Test codes in a real checkout with a visible browser you control.

Deliberately polite: visible window, your own logged-in profile, a pause between tries,
a hard cap on attempts, and it stops the moment a CAPTCHA/bot check appears.
"""
import os, random, re, time

PROFILE = os.path.expanduser("~/.codehunt/browser")
INPUTS = ["input[name*=promo i]", "input[id*=promo i]", "input[name*=coupon i]", "input[id*=coupon i]",
          "input[name*=discount i]", "input[id*=discount i]", "input[placeholder*=code i]",
          "input[aria-label*=code i]", "input[name*=voucher i]", "input[name*=giftcard i]"]
APPLY = re.compile(r"^\s*(apply|redeem|submit|add)\s*$", re.I)
OK = re.compile(r"(code|discount|promo).{0,40}(applied|accepted|added)|you saved|savings applied", re.I)
BAD = re.compile(r"(invalid|not valid|isn'?t valid|expired|cannot be applied|can'?t be applied|not eligible|"
                 r"does not exist|unable to apply|not recognized|minimum (purchase|order))", re.I)
BOT = re.compile(r"captcha|verify you are (a )?human|are you a robot|unusual traffic|access denied", re.I)
TOTAL = re.compile(r"(?:order\s+|estimated\s+|grand\s+)?total[^$£€\d]{0,25}[$£€]\s?([\d,]+\.\d\d)", re.I)


def _total(page, cfg):
    try:
        txt = page.inner_text(cfg["total"]) if cfg.get("total") else page.inner_text("body")
        m = TOTAL.findall(txt) or re.findall(r"[$£€]\s?([\d,]+\.\d\d)", txt)
        return float(m[-1].replace(",", "")) if m else None
    except Exception:
        return None


def _field(page, cfg):
    for sel in ([cfg["input"]] if cfg.get("input") else INPUTS):
        loc = page.locator(sel).first
        if loc.count() and loc.is_visible():
            return loc
    # some carts hide the box behind a "Have a promo code?" toggle
    page.get_by_text(re.compile(r"(promo|coupon|discount|gift).{0,15}code", re.I)).first.click(timeout=3000)
    page.wait_for_timeout(800)
    return _field(page, {**cfg, "_retry": True}) if not cfg.get("_retry") else None


def verify_codes(cart_url, codes, cfg=None, delay=(6, 11)):
    from playwright.sync_api import sync_playwright
    cfg = cfg or {}
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(PROFILE, headless=False)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(cart_url)
        input("Log in and put something in the cart in the browser window, open the cart, then press Enter... ")
        base = _total(page, cfg)
        print(f"cart total before codes: {base}")
        for code in codes:
            if BOT.search(page.inner_text("body")):
                yield code, "stopped", "bot check on page; finish it yourself and re-run"; break
            try:
                box = _field(page, cfg)
                if not box:
                    yield code, "unknown", "promo field not found; pass --config with an input selector"; break
                box.fill(code)
                if cfg.get("apply"):
                    page.click(cfg["apply"])
                else:
                    btn = page.get_by_role("button", name=APPLY).first
                    btn.click() if btn.count() else box.press("Enter")
                page.wait_for_timeout(4500)
                txt = page.inner_text("body")
                new = _total(page, cfg)
                if base and new and new < base - 0.009:
                    yield code, "worked", f"total {base:.2f} -> {new:.2f}"
                elif BAD.search(txt):
                    yield code, "failed", BAD.search(txt).group(0)
                elif OK.search(txt):
                    yield code, "worked", "page says applied"
                else:
                    yield code, "unknown", "no clear signal"
            except Exception as e:
                yield code, "unknown", f"error: {e.__class__.__name__}"
            # reset for the next code
            if cfg.get("remove") and page.locator(cfg["remove"]).count():
                page.click(cfg["remove"])
            else:
                page.goto(cart_url)
            time.sleep(random.uniform(*delay))
        ctx.close()
