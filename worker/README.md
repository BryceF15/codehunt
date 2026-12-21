# codehunt relay (optional, free)

Lets the web app search without your Firecrawl key ever being on your phone or in the public page.
It accepts only the two calls the app makes, only with your passphrase, and only the coupon-feed data tool, so nobody else can spend your credits through it.

```bash
cd worker
npx wrangler login
npx wrangler secret put FIRECRAWL_API_KEY   # your fc-... key
npx wrangler secret put RELAY_TOKEN         # make up a long passphrase
# optional: in wrangler.toml set ALLOWED_ORIGIN = "https://<you>.github.io"
npx wrangler deploy                         # prints https://codehunt-relay.<you>.workers.dev
```

Then in the app: Settings → My relay → paste that URL and the passphrase.
Cloudflare's free plan covers 100,000 requests a day; a deep hunt makes about 15–35.

Test locally: `node --test test.mjs`
