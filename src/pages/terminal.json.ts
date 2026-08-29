/**
 * The virtual filesystem as JSON.
 *
 * Same tree the TUI browses and the curl card prints, published so the terminal
 * can be hydrated without shipping the content module twice, and so anyone
 * curious can read the whole site as data.
 */

import { buildContent } from '../terminal/content';

export function GET(): Response {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return new Response(JSON.stringify(buildContent(today), null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
