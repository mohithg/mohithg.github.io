// The live series posts, read at build time from the files in
// src/pages/writing/. Call these only from .astro frontmatter and pass the
// results down as props: the glob must never end up in a client bundle. A post
// goes live when the publish job copies it into src/pages/writing and deploys,
// so each build picks up whatever has been published since the last one.
import { linksByDimension, moveLinks, cardLinks, type LivePost } from './links';
import type { DimensionId } from './model';

const POSTS = import.meta.glob<{ tags?: string[]; publishDate?: string }>('/src/pages/writing/*.mdx', {
  eager: true,
  import: 'frontmatter',
});

const slugOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.mdx$/, '');

function livePosts(): LivePost[] {
  return Object.entries(POSTS).map(([path, fm]) => ({ slug: slugOf(path), tags: fm?.tags, publishDate: fm?.publishDate }));
}

const today = () => new Date().toISOString().slice(0, 10);

/** For the moves: one live post link per dimension, where there is one. */
export function liveMoveLinks(): Partial<Record<DimensionId, string>> {
  return moveLinks(linksByDimension(livePosts(), today()));
}

/** For the proof cards: a live post link per card, or undefined. */
export function liveCardLinks(cards: readonly { dimension: DimensionId }[]): (string | undefined)[] {
  return cardLinks(cards, linksByDimension(livePosts(), today()));
}
