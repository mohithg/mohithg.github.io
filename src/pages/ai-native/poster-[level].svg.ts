// The six ladder posters as static .svg files (/ai-native/poster-l0.svg …).
// The pitch page shows them per panel without JavaScript or under reduced
// motion; as lazy images they stay out of its HTML and are never fetched by
// visitors who get the live scene.
import type { APIRoute } from 'astro';
import { posterSvg } from '../../components/ai-native/level-layout';
import { LEVELS } from '../../lib/ai-native/model';

export function getStaticPaths() {
  return LEVELS.map((l) => ({ params: { level: `l${l.id}` }, props: { n: l.id } }));
}

export const GET: APIRoute = ({ props }) => {
  // The inline poster positions itself inside a frame; a standalone file must not.
  const svg = posterSvg({ progress: props.n, variant: 'hero', uid: `file${props.n}` }).replace(/ style="[^"]*"/, '');
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' } });
};
