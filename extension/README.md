# codehunt (browser extension)

Works in Brave, Chrome, Edge and Arc (Manifest V3).

## Install in Brave now (unpacked)
1. Unzip, then go to `brave://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick the `codehunt-ext` folder.
3. Settings opens: paste your Firecrawl key (firecrawl.dev → API keys).
4. Pin codehunt from the puzzle-piece menu, go to any store, click the icon.

**Quick scan** (~15–40 credits) uses the coupon feeds (Honey, DealNews, …) plus 3 web searches. **Deep hunt** (~80–150 credits) runs about 14 searches, then searches each top code by name to confirm it.
**Never give up** (on by default in Settings): if a deep hunt finds no solid code, it also searches every major coupon site at once, the store's own pages and archived marketing emails (Milled), creator and podcast codes, and X/Instagram/Reddit posts, plus a full coupon-feed lookup. It always ends with an "Other ways to save" list (signup offers, ID-verified discounts, cashback, discounted gift cards, abandoned-cart and price-match tips).
**Try top codes in my cart**: open the cart or checkout page first. It tries up to 8 codes at a human pace, stops at the first one that lowers the total; press again to work through the next batch, and stops if a bot check appears.

## Publish to the Chrome Web Store (Brave installs from it)
Upload `codehunt-store-upload.zip` (no tests or docs inside). Every listing field, permission justification and privacy answer is already written in `CHROMEWEBSTORE.md`. Host `PRIVACY.md` somewhere public first.

## Develop
`node --test test/hunt.test.mjs` runs the scoring/extraction tests. Core logic: `lib/hunt.js`; cart tester: `lib/tester.js`; background jobs: `background.js`.
