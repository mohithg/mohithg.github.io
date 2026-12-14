/**
 * curl mohithg.com
 *
 * The entire job: if a terminal asks for the root URL, hand it the pre-rendered
 * card instead of an HTML page. Everything else, including every browser and
 * every crawler, is passed straight through untouched. That is deliberate. The
 * site and its SEO must not be able to tell this worker exists.
 *
 * There is no layout logic here on purpose. /curl.txt and /curl.plain.txt are
 * built by src/terminal/card.ts at build time, so this stays a sniff plus a
 * static asset fetch, and stays cacheable.
 *
 * The route in wrangler.jsonc is scoped to the root path only, which is what
 * keeps the subrequest for /curl.txt from re-entering this worker.
 */

/**
 * Agents that get the card. Anchored on word boundaries so a browser UA that
 * merely contains one of these substrings does not trip it.
 */
const TERMINAL_AGENTS =
  /(?:^|[\s(/;])(?:curl|wget|httpie|libwww-perl|python-requests|python-urllib|windowspowershell|powershell|go-http-client|reqwest|http_request2|lwp-request)(?:[/\s;)]|$)/i;

/**
 * Clients that usually write the response to a file rather than to a TTY.
 * Sending them escape sequences leaves literal garbage in the saved file, so
 * they get the plain card even without asking.
 */
const FILE_FIRST_AGENTS = /(?:wget|python-requests|python-urllib|libwww-perl|go-http-client|reqwest|lwp-request)/i;

const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600';

/**
 * The one URL for every page has no extension and no trailing slash. That is
 * what the sitemap, the canonicals and every internal link use.
 *
 * GitHub Pages still answers `/about.html` (with a canonical pointing at
 * `/about`) and 404s on `/about/`. Old links, shares and guesses for both
 * forms reach Google anyway, and both clutter Search Console. A 301 to the
 * clean URL settles them for good. Returns null when the path is already clean.
 */
export function cleanPath(pathname) {
  let p = pathname;
  if (p.endsWith('.html')) p = p.slice(0, -'.html'.length);
  if (p === '/index' || p.endsWith('/index')) p = p.slice(0, -'index'.length);
  if (p.length > 1) p = p.replace(/\/+$/, '') || '/';
  return p === pathname ? null : p;
}

function isTerminal(ua) {
  return TERMINAL_AGENTS.test(ua);
}

/**
 * NO_COLOR is an environment convention, not a header, so there is nothing
 * standard to read. Honour every plausible way someone expresses it: the query
 * string, or a header they passed by hand.
 */
function wantsPlain(url, headers, ua) {
  const q = url.searchParams;
  if (q.has('plain') || q.has('no-color') || q.has('nocolor') || q.has('no_color')) return true;
  if (q.get('color') === '0' || q.get('color') === 'false' || q.get('color') === 'no') return true;

  for (const name of ['no-color', 'no_color', 'x-no-color']) {
    const v = headers.get(name);
    if (v !== null && v !== '0' && v.toLowerCase() !== 'false') return true;
  }
  return FILE_FIRST_AGENTS.test(ua);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    const ua = request.headers.get('user-agent') || '';
    const terminal = isTerminal(ua);
    const readOnly = request.method === 'GET' || request.method === 'HEAD';
    const clean = readOnly ? cleanPath(url.pathname) : null;

    // Plain http.
    //
    // This branch only ever runs with "Always Use HTTPS" turned OFF in the
    // dashboard, because that setting redirects at the edge before Workers get
    // a look. It has to be off for `curl mohithg.com` to work with no flags:
    // curl does not follow a redirect unless you pass -L, so with the setting
    // on, a bare curl sees the 301 page and stops. Turning it off is only safe
    // because this worker does the redirect itself, for everyone except the
    // terminal asking for the root, which is the one request we exist to serve.
    if (url.protocol === 'http:') {
      if (url.pathname === '/' && terminal && (request.method === 'GET' || request.method === 'HEAD')) {
        return serveCard(url, request, ua);
      }
      const secure = new URL(url);
      secure.protocol = 'https:';
      if (clean) secure.pathname = clean;
      return Response.redirect(secure.toString(), 301);
    }

    if (clean) {
      const target = new URL(url);
      target.pathname = clean;
      return Response.redirect(target.toString(), 301);
    }

    // Root path only. Anything else is none of this worker's business.
    if (url.pathname !== '/') return fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return fetch(request);

    if (!terminal) return fetch(request);

    // curl and wget send Accept: */* and mean it. A Go uptime check or a link
    // unfurler asking specifically for text/html is not a person at a prompt,
    // so give it the page it asked for. An explicit ?plain or ?card overrides.
    const accept = request.headers.get('accept') || '';
    if (/text\/html/i.test(accept) && !url.searchParams.has('card')) return fetch(request);

    return serveCard(url, request, ua);
  },
};

/**
 * Fetch the pre-rendered card and return it as plain text.
 *
 * The asset always comes over https even when the client asked over http, so
 * the hop to the origin is never in the clear.
 */
async function serveCard(url, request, ua) {
  const asset = wantsPlain(url, request.headers, ua) ? '/curl.plain.txt' : '/curl.txt';
  const origin = `https://${url.host}`;

  try {
    const res = await fetch(new URL(asset, origin).toString(), {
      cf: { cacheTtl: 300, cacheEverything: true },
    });
    if (!res.ok) return fetch(request);

    // A HEAD reply must not carry a body, and constructing one with a body is
    // a runtime error rather than something the platform quietly fixes.
    return new Response(request.method === 'HEAD' ? null : res.body, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': CACHE_CONTROL,
        // The same URL now answers differently per client, so say so.
        Vary: 'User-Agent',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    // Fail open. A broken worker must never be able to take the site down.
    return fetch(request);
  }
}
