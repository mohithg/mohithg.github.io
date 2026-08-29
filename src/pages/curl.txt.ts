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
  // The clock lives out here. Nothing under src/terminal/ reads it, which is
  // what keeps every frame a pure function of its inputs.
  const d = new Date();
  const now = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

  return new Response(renderCard(buildContent(now), { color: true, now }), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
