/**
 * Worker tests.
 *
 * The worker sits in front of the whole site, so the property that matters most
 * is not "does curl get the card" but "can this ever affect anyone else". Every
 * browser, every crawler, every path other than the root, and every failure of
 * the asset fetch must come back byte-identical to the origin response.
 *
 * Node 22 has Request, Response and fetch as globals, so the worker module runs
 * here unmodified.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import worker from '../worker/curl.js';

const ORIGIN = 'ORIGIN-HTML';
const CARD = 'ANSI-CARD';
const PLAIN = 'PLAIN-CARD';

/** Swap in a fetch that records what the worker asked for. */
function harness({ assetStatus = 200, assetThrows = false } = {}) {
  const calls = [];
  globalThis.fetch = async (input) => {
    // The worker fetches the card by URL string and passes traffic through by
    // handing back the original Request. Telling those apart matters: a
    // pass-through of /curl.txt itself must reach the origin, not the mock card.
    const isSubrequest = typeof input === 'string';
    const url = isSubrequest ? input : input.url;
    calls.push(url);
    if (isSubrequest) {
      if (assetThrows) throw new Error('network');
      return new Response(url.includes('plain') ? PLAIN : CARD, { status: assetStatus });
    }
    return new Response(ORIGIN, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  return calls;
}

const get = (url, ua, headers = {}) =>
  worker.fetch(new Request(url, { headers: { 'user-agent': ua, ...headers } }));

const BROWSERS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  'Twitterbot/1.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Gecko/20100101 Firefox/121.0',
];

const TERMINALS = ['curl/8.4.0', 'Wget/1.21.4', 'HTTPie/3.2.2', 'python-requests/2.31.0'];

test('worker: browsers and crawlers are passed through untouched', async () => {
  for (const ua of BROWSERS) {
    harness();
    const res = await get('https://mohithg.com/', ua);
    assert.equal(await res.text(), ORIGIN, `${ua.slice(0, 30)} did not reach the origin`);
  }
});

test('worker: terminal agents get the ANSI card', async () => {
  for (const ua of TERMINALS.slice(0, 1)) {
    harness();
    const res = await get('https://mohithg.com/', ua);
    assert.equal(await res.text(), CARD);
    assert.match(res.headers.get('content-type'), /text\/plain/);
    assert.equal(res.headers.get('vary'), 'User-Agent');
  }
});

test('worker: agents that usually save to a file get the plain card', async () => {
  for (const ua of ['Wget/1.21.4', 'python-requests/2.31.0']) {
    harness();
    const res = await get('https://mohithg.com/', ua);
    assert.equal(await res.text(), PLAIN, `${ua} should not be sent escape codes`);
  }
});

test('worker: ?plain forces the no-colour card', async () => {
  harness();
  const res = await get('https://mohithg.com/?plain', 'curl/8.4.0');
  assert.equal(await res.text(), PLAIN);
});

test('worker: only the root path is ever intercepted', async () => {
  for (const path of ['/about', '/writing', '/terminal', '/curl.txt', '/index.html', '/work/portfoliopilot']) {
    harness();
    const res = await get(`https://mohithg.com${path}`, 'curl/8.4.0');
    assert.equal(await res.text(), ORIGIN, `${path} must not be intercepted`);
  }
});

test('worker: non-GET methods are passed through', async () => {
  harness();
  const res = await worker.fetch(
    new Request('https://mohithg.com/', { method: 'POST', headers: { 'user-agent': 'curl/8.4.0' } }),
  );
  assert.equal(await res.text(), ORIGIN);
});

test('worker: fails open when the card cannot be fetched', async () => {
  // A worker that can 500 is a worker that can take the website down.
  harness({ assetStatus: 404 });
  assert.equal(await (await get('https://mohithg.com/', 'curl/8.4.0')).text(), ORIGIN);

  harness({ assetThrows: true });
  assert.equal(await (await get('https://mohithg.com/', 'curl/8.4.0')).text(), ORIGIN);
});

test('worker: a browser UA merely containing an agent name is not misread', async () => {
  // "Curling" or a path segment must not trip the sniff.
  harness();
  const res = await get(
    'https://mohithg.com/',
    'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 CurlyBrowser/2.0 Safari/537.36',
  );
  assert.equal(await res.text(), ORIGIN);
});

test('worker: a missing user-agent falls through to the origin', async () => {
  harness();
  const res = await worker.fetch(new Request('https://mohithg.com/'));
  assert.equal(await res.text(), ORIGIN);
});

/* ------------------------------------------------------------------ *
 * Plain http
 *
 * These only matter with "Always Use HTTPS" off in the dashboard, which is
 * what a bare `curl mohithg.com` needs. Once it is off, the worker owns the
 * redirect, so browsers must still never be left on http.
 * ------------------------------------------------------------------ */

test('worker: a bare curl over http gets the card, no -L required', async () => {
  harness();
  const res = await get('http://mohithg.com/', 'curl/8.4.0');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), CARD);
});

test('worker: browsers on http are redirected to https, every path', async () => {
  for (const url of ['http://mohithg.com/', 'http://mohithg.com/about', 'http://mohithg.com/writing']) {
    harness();
    const res = await get(url, BROWSERS[0]);
    assert.equal(res.status, 301, `${url} must redirect`);
    assert.equal(res.headers.get('location'), url.replace('http://', 'https://'));
  }
});

test('worker: a terminal on http asking for a non-root path is redirected too', async () => {
  harness();
  const res = await get('http://mohithg.com/about', 'curl/8.4.0');
  assert.equal(res.status, 301);
});

test('worker: the card subrequest goes over https even when the client used http', async () => {
  const calls = harness();
  await get('http://mohithg.com/', 'curl/8.4.0');
  const sub = calls.find((u) => u.includes('curl'));
  assert.ok(sub?.startsWith('https://'), `subrequest was not https: ${sub}`);
});

test('worker: https traffic to other paths still passes straight through', async () => {
  // The route covers the zone now, so this is the guard that keeps the rest of
  // the site out of the worker's way, and the reason the subrequest cannot loop.
  for (const path of ['/about', '/curl.txt', '/terminal', '/writing/agent-evals']) {
    harness();
    const res = await get(`https://mohithg.com${path}`, 'curl/8.4.0');
    assert.equal(await res.text(), ORIGIN, `${path} must pass through`);
  }
});
