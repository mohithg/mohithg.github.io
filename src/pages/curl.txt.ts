/**
 * `curl mohithg.com` lands here.
 *
 * The card is rendered at build time so the edge worker never has to know
 * anything about layout. See worker/curl.js for the User-Agent sniff that
 * routes terminals to this file and browsers to the real site.
 */

import { renderCard } from '../terminal/card';
import { buildContent } from '../terminal/content';

export function GET(): Response {
  return new Response(renderCard(buildContent(), { color: true }), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
