// Which live post a move or a proof card links to. Matching is by dimension
// only: a post's dimension is its first tag, and a move or card links
// to the oldest live post in its dimension. The page passes in what is in
// src/pages/writing at build time.
import { tagDimension, type DimensionId } from './model';

export interface LivePost {
  slug: string;
  tags?: readonly string[];
  publishDate?: string;
}

const href = (slug: string) => `/writing/${slug}`;

/** Live post links in each dimension, oldest first. Posts dated after `today` are left out. */
export function linksByDimension(posts: readonly LivePost[], today: string): Partial<Record<DimensionId, string[]>> {
  const out: Partial<Record<DimensionId, string[]>> = {};
  const sorted = posts
    .filter((p) => !p.publishDate || p.publishDate <= today)
    .slice()
    .sort((a, b) => (a.publishDate ?? '').localeCompare(b.publishDate ?? '') || a.slug.localeCompare(b.slug));
  for (const p of sorted) {
    const d = tagDimension(p.tags);
    if (d) (out[d] ??= []).push(href(p.slug));
  }
  return out;
}

/** One link per dimension, for the moves: the oldest live post in it. */
export function moveLinks(byDim: Partial<Record<DimensionId, string[]>>): Partial<Record<DimensionId, string>> {
  const out: Partial<Record<DimensionId, string>> = {};
  for (const [d, links] of Object.entries(byDim) as [DimensionId, string[]][]) if (links[0]) out[d] = links[0];
  return out;
}

/**
 * One link per card, in order. Cards that share a dimension take its posts in
 * turn, and reuse the first once they run out. No live post, no link.
 */
export function cardLinks(cards: readonly { dimension: DimensionId }[], byDim: Partial<Record<DimensionId, string[]>>): (string | undefined)[] {
  const used = new Map<DimensionId, number>();
  return cards.map(({ dimension }) => {
    const links = byDim[dimension] ?? [];
    if (!links.length) return undefined;
    const n = used.get(dimension) ?? 0;
    used.set(dimension, n + 1);
    return links[n] ?? links[0];
  });
}
