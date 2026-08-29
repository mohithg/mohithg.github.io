# curl mohithg.com

A Cloudflare Worker that intercepts the root URL for terminal clients and
returns a pre-rendered ANSI card. Browsers and crawlers fall through to the
origin untouched, so the site and its SEO are unaffected.

## How it fits together

```
curl mohithg.com                    (http, no -L)
  -> Cloudflare route  mohithg.com/*
     -> worker/curl.js
        http  + root + terminal UA -> the card, served over http
        http  + anything else      -> 301 to https
        https + not the root path  -> fetch(request), straight to origin
        https + root + terminal UA -> the card
        https + root + browser     -> fetch(request), the real site
```

All rendering happens at build time. `src/terminal/card.ts` builds the card from
the same virtual filesystem the interactive terminal browses, and the Astro
endpoints `src/pages/curl.txt.ts` and `src/pages/curl.plain.txt.ts` emit it into
`dist/`. The worker owns no layout logic, which is why it stays cacheable and
why the card can never drift from `/terminal`.

The zone is already on Cloudflare in front of GitHub Pages, so there is **no DNS
change to make**. The route attaches to the existing zone.

## Prerequisites

- A Cloudflare account with the `mohithg.com` zone (the one already proxying
  GitHub Pages).
- `wrangler`, run through pnpm so nothing is installed globally:
  `pnpm dlx wrangler@latest --version`
- The site deployed first. The worker fetches `/curl.txt` from the origin, so
  that asset must exist before the worker is useful.


## Required: turn off "Always Use HTTPS"

`curl mohithg.com` speaks plain http, and curl does not follow a redirect
unless you pass `-L`. Cloudflare's "Always Use HTTPS" redirects at the edge
**before** Workers run, so with it on, a bare curl sees a 301 page and stops
before this worker is ever consulted.

Dashboard: **SSL/TLS > Edge Certificates > Always Use HTTPS > off**.

That is safe here, and deliberately so:

- The worker now performs the redirect itself, for every request except the one
  it exists to serve (a terminal asking for the root). Browsers on http are 301'd
  to https on every path, which is exactly what the setting was doing.
- The zone already sends HSTS with `preload`, so browsers that have seen the
  site once, and every browser if the domain is on the preload list, will not
  even attempt http.
- The card is public information, and the worker still fetches it from the
  origin over https regardless of how the client connected.

If you would rather not touch the setting, leave it on and keep
`curl -L mohithg.com` as the published command. In that case narrow the route
in `wrangler.jsonc` back to `mohithg.com/`, so the worker stays out of every
other request on the zone.

## Deploy

```bash
# 1. Build and publish the site so /curl.txt and /curl.plain.txt exist.
pnpm build
curl -sI https://mohithg.com/curl.txt | head -n 1   # expect 200

# 2. Authenticate. Opens a browser, one time per machine.
pnpm dlx wrangler@latest login

# 3. Deploy the worker and attach the route.
pnpm dlx wrangler@latest deploy
```

`deploy` reads `wrangler.jsonc` at the repo root and creates the route
`mohithg.com/`. That pattern has no trailing wildcard, so it matches the root
URL and nothing else. This is what stops the worker's own subrequest for
`/curl.txt` from re-entering the worker. A route pattern with no query string
matches any query string, so `mohithg.com/?plain` still reaches the worker.

The route covers the apex host only. `www.mohithg.com` is expected to redirect
to the apex; if it is ever served directly, add a second route entry for it.

## Verify

```bash
# The card, in colour.
curl mohithg.com

# The escape-free card, three ways to ask for it.
curl "mohithg.com/?plain"
curl -H 'No-Color: 1' mohithg.com
wget -qO- mohithg.com

# HEAD is answered with headers only, no body.
curl -sI mohithg.com | grep -i content-type

# Browsers must be untouched: expect text/html and the real page.
curl -sI -A 'Mozilla/5.0' mohithg.com | grep -i content-type

# Everything below the root must be untouched: expect text/html.
curl -sI -A 'curl/8.0.1' mohithg.com/about | grep -i content-type

# Escape sequences present in one, absent in the other.
curl -s mohithg.com | grep -c $'\x1b'
curl -s mohithg.com/curl.plain.txt | grep -c $'\x1b'   # expect 0
```

Live logs while testing:

```bash
pnpm dlx wrangler@latest tail mohithg-curl
```

## Roll back

```bash
# List deployments, newest first.
pnpm dlx wrangler@latest deployments list --name mohithg-curl

# Roll back to a previous version id (prompts for confirmation).
pnpm dlx wrangler@latest rollback <version-id> --name mohithg-curl
```

To remove the interception entirely and send every client back to GitHub Pages:

```bash
pnpm dlx wrangler@latest delete --name mohithg-curl
```

Deleting the worker deletes its route with it, and the zone serves the origin
exactly as it did before. The worker also fails open on its own: if the fetch
for `/curl.txt` errors or returns a non-200, it falls through to the origin
rather than serving an error, so a bad asset cannot take the site down.

## Editing the card

Do not edit the worker to change what is printed. Edit `src/terminal/card.ts`
(layout) or the content tree it reads (copy), rebuild, and redeploy the site.
The worker only needs redeploying when the sniffing rules themselves change.
