# Chrome Web Store Listing — codehunt: Promo Codes That Work

> Last Updated: 2026-12-20

## Store Listing

**Extension Name**
codehunt: Promo Codes That Work

**Short Description** (≤132)
Finds promo codes for the store you're on, ranks them by how likely they are to work, and tries the best ones in your cart.

**Detailed Description**
codehunt finds discount codes for the store you're shopping at and tells you which ones are most likely to work.

What it does:
Searches coupon sites, Reddit, Slickdeals, deal blogs and the store's own pages for codes.
Ranks every code by how many independent sources mention it, how recently it was seen, and whether people report it working or expired.
Hides employee-only, single-use and expired codes.
If nothing solid turns up, keeps searching every coupon site, the store's own emails and pages, creator and podcast codes, and social posts.
Always lists other ways to save: signup offers, student and military programs, cashback, discounted gift cards and more.
Tries the top codes in your cart with one click and stops as soon as one lowers your total.
Learns from your results: sources whose codes keep failing count for less next time.

How to use it:
1. Add your free Firecrawl API key in Settings (firecrawl.dev).
2. On a store's website, click the codehunt icon and choose Quick scan, or Deep hunt to search harder.
3. Click a code to copy it, or press "Try top codes in my cart" on the cart or checkout page.
4. Mark codes ✓ or ✗ so future rankings improve.

Privacy:
codehunt only contacts the web when you press a button, and then sends only the store's name and domain. Your results stay in your browser. No tracking, ads or affiliate links.

**Category**: Shopping
**Single Purpose**: Finds and tests promo codes for the online store the user is currently viewing.
**Primary Language**: English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon | 128×128 PNG | ✅ Ready | icons/icon-128.png |
| Screenshot 1 | 1280×800 | ✅ Ready | store-assets/screenshot-1.png |
| Screenshot 2 | 1280×800 | ⬜ Not created | (cart page with a code applied) |
| Small Promo Tile | 440×280 | ⬜ Not created | |

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| storage | permissions | Saves the user's API key, the codes found for each store, and which codes worked, so results show instantly and ranking improves over time. |
| activeTab | permissions | Reads the address of the tab the user clicked the icon on, to know which store to find codes for. |
| scripting | permissions | When the user presses "Try top codes in my cart", types each code into that store's promo box and reads the order total to see whether it worked. |
| https://api.firecrawl.dev/* | host_permissions | The search service codehunt uses to find codes on coupon sites, forums and store pages. |
| https://*/* | optional_host_permissions | Requested for one store at a time, only when the user presses "Try top codes in my cart", so codes can still be tried after the cart page reloads. Never requested automatically. |

**Remote code**: No. All code ships in the package.

## Privacy & Data Use

- Collects: website content (only the store domain/name the user searches for, sent to Firecrawl on request).
- Does not collect personal info, health, financial/payment info, authentication info, communications, location, or browsing history.
- Certify: not sold to third parties; not used for unrelated purposes; not used for creditworthiness.
- Privacy policy URL: host PRIVACY.md (e.g., GitHub Pages) and paste the link. ⬜ Not hosted yet

## Version History

| Version | Date | Notes |
|---------|------|-------|
| 1.1.0 | 2026-12-20 | Never-give-up sweep (every coupon site, store emails, creator/podcast codes, social), numeric codes, "other ways to save" list, try-next-batch, rate-limit handling. |
| 1.0.0 | 2026-12-20 | First release: quick/deep code search, confidence ranking, try-in-cart, learning from results. |

## Pre-publish checklist
- [ ] Host PRIVACY.md and add your contact email
- [ ] One-time $5 developer registration at chrome.google.com/webstore/devconsole
- [ ] Upload `codehunt-store-upload.zip`
- [ ] Add screenshot(s) and fill this sheet into the dashboard
