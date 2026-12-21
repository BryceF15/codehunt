// These functions are injected into the store's page one at a time, so each must be self-contained.

// Try one code. Returns {status, before, after, note}. If the page reloads mid-try, the caller
// re-reads the result with readOutcome().
export async function tryCode(code, before) {
  const BOT = /captcha|verify you are (a )?human|are you a robot|unusual traffic|access denied/i;
  const OK = /(code|discount|promo|coupon).{0,40}(applied|accepted|added)|you saved|savings applied/i;
  const BAD = /(invalid|not valid|isn'?t valid|expired|cannot be applied|can'?t be applied|not eligible|does not exist|unable to apply|not recognized|minimum (purchase|order)|not applicable)/gi;
  const TOTAL = /(?:order\s+|estimated\s+|grand\s+)?total[^$£€\d]{0,25}[$£€]\s?([\d,]+\.\d\d)/gi;
  const text = () => document.body?.innerText || "";
  const total = () => {
    const t = text(); const m = [...t.matchAll(TOTAL)];
    const any = m.length ? m : [...t.matchAll(/[$£€]\s?([\d,]+\.\d\d)/g)];
    return any.length ? parseFloat(any[any.length - 1][1].replace(/,/g, "")) : null;
  };
  const visible = (el) => !!el && el.offsetParent !== null && !el.disabled;
  const SEL = ["input[name*=promo i]", "input[id*=promo i]", "input[name*=coupon i]", "input[id*=coupon i]",
    "input[name*=discount i]", "input[id*=discount i]", "input[placeholder*=code i]", "input[aria-label*=code i]",
    "input[name*=voucher i]", "input[id*=voucher i]", "input[name*=giftcard i]", "input[name*=reduction i]"];
  const findField = () => SEL.map((s) => [...document.querySelectorAll(s)].find(visible)).find(Boolean);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  if (BOT.test(text())) return { status: "bot", note: "bot check on the page" };
  let field = findField();
  if (!field) { // many carts hide the box behind "Have a promo code?"
    const toggle = [...document.querySelectorAll("button, a, summary, [role=button], span, div")]
      .find((el) => el.children.length < 3 && /(promo|coupon|discount|gift|voucher).{0,15}code/i.test(el.textContent || "") && visible(el));
    toggle?.click(); await sleep(900); field = findField();
  }
  if (!field) return { status: "nofield", note: "couldn't find the promo code box on this page" };

  const start = before ?? total();
  // compare whole message lines, so a repeat "invalid" for a new code still counts as fresh
  const badLines = () => text().split(/\n+/).map((l) => l.trim().toLowerCase()).filter((l) => l.length < 300 && l.match(BAD));
  const badBefore = new Set(badLines());
  field.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, code); // works with React inputs
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(250);

  let scope = field.closest("form") || field.parentElement;
  let btn = null;
  for (let i = 0; i < 5 && scope && !btn; i++, scope = scope.parentElement) {
    btn = [...scope.querySelectorAll("button, input[type=submit], [role=button]")]
      .find((b) => visible(b) && /^\s*(apply|redeem|submit|add|use|ok|go|→)\s*$/i.test(b.textContent || b.value || ""));
  }
  if (btn) btn.click();
  else if (field.form?.requestSubmit) field.form.requestSubmit();
  else field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));

  await sleep(5000);
  const after = total();
  const fresh = badLines().filter((l) => !badBefore.has(l));
  if (start && after && after < start - 0.009) return { status: "worked", before: start, after, note: `total ${start.toFixed(2)} → ${after.toFixed(2)}` };
  if (fresh.length) return { status: "failed", before: start, after, note: fresh[0].slice(0, 80) };
  if (OK.test(text())) return { status: "worked", before: start, after, note: "page says applied" };
  return { status: "unknown", before: start, after, note: "no clear signal" };
}

export function readOutcome(before) {
  const TOTAL = /(?:order\s+|estimated\s+|grand\s+)?total[^$£€\d]{0,25}[$£€]\s?([\d,]+\.\d\d)/gi;
  const t = document.body?.innerText || "";
  const m = [...t.matchAll(TOTAL)];
  const after = m.length ? parseFloat(m[m.length - 1][1].replace(/,/g, "")) : null;
  if (before && after && after < before - 0.009) return { status: "worked", before, after, note: `total ${before.toFixed(2)} → ${after.toFixed(2)}` };
  if (/(invalid|not valid|expired|cannot be applied|not eligible|does not exist)/i.test(t)) return { status: "failed", before, after, note: "store rejected it" };
  return { status: "unknown", before, after, note: "page reloaded; no clear signal" };
}
