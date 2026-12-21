# codehunt

Finds promo codes that actually work. It pulls from coupon feeds (Honey, DealNews, …), coupon sites, Reddit, Slickdeals, the store's own pages and archived emails, and creator and podcast codes. Then it ranks every code by how many independent sources back it, how recently it was seen, and whether people say it worked or expired. When no code turns up, it says so and lists other ways to save.

| Folder | What it is | Use it for |
|---|---|---|
| [`web/`](web) | Phone-friendly web app (save to home screen) | Finding codes on your phone to paste into apps |
| [`extension/`](extension) | Brave / Chrome extension | Finding codes on desktop **and trying them in your cart** with one click |
| [`worker/`](worker) | Optional Cloudflare relay | Keeping your Firecrawl key off your phone and out of the public page |
| [`cli/`](cli) | Python command line | Terminal / scripts / Termux |

All of them share one search-and-ranking engine (`extension/lib/hunt.js`, copied to `web/lib/`; CI checks that the copies match).

## Web app

1. Push this repo to GitHub, then go to **Settings → Pages → Source: GitHub Actions**. Each push to `main` runs the tests and publishes `web/` to `https://<you>.github.io/<repo>/`.
2. Open that URL on your phone. **iPhone:** Share → Add to Home Screen. **Android:** ⋮ → Install app.
3. Tap ⚙ and add your Firecrawl key, or set up the [relay](worker/README.md), which is recommended so the key isn't stored in the browser.
4. Type a store name or website. **Quick scan** costs ~15–40 credits. **Deep hunt** costs ~80–150 and sweeps every source when nothing solid turns up. Tap a code to copy it, then mark ✓ or ✗ so future rankings improve.

Your key, results and history stay in that browser's storage. Links like `?store=allbirds.com` open straight to a store.

## Extension

`brave://extensions` → Developer mode → **Load unpacked** → `extension/`. Publishing details: [`extension/CHROMEWEBSTORE.md`](extension/CHROMEWEBSTORE.md).

## Tests

```bash
node --test extension/test/hunt.test.mjs   # extraction, ranking, dates, learning, escalation, real-page regressions
node --test worker/test.mjs                # relay auth, origin, path and tool allow-lists
python -m pytest -q cli/tests
```
