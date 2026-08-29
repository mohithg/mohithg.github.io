/**
 * The virtual filesystem as JSON.
 *
 * Same tree the TUI browses and the curl card prints, published so the terminal
 * can be hydrated without shipping the content module twice, and so anyone
 * curious can read the whole site as data.
 */

import { buildContent } from '../terminal/content';

export function GET(): Response {
  return new Response(JSON.stringify(buildContent(), null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
