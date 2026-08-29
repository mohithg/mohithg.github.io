/**
 * The escape-free card, for pipes, redirects and less.
 *
 * Served by worker/curl.js when the request carries a no-colour hint, or when
 * the client is one of the fetch-to-a-file agents (wget, python-requests) where
 * ANSI would end up as literal garbage in a saved file.
 */

import { renderCard } from '../terminal/card';
import { buildContent } from '../terminal/content';

export function GET(): Response {
  // The clock lives out here. Nothing under src/terminal/ reads it, which is
  // what keeps every frame a pure function of its inputs.
  const d = new Date();
  const now = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

  return new Response(renderCard(buildContent(now), { color: false, now }), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
