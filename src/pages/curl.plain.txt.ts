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
  return new Response(renderCard(buildContent(), { color: false }), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
