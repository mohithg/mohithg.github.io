/**
 * Generate src/lib/reading-times.json.
 *
 * The terminal shows a per-post "Length", and the honest way to get it is to
 * count the words. Doing that in the browser would mean importing 88 essay
 * bodies (roughly 700KB) to print one number each, so it is measured here at
 * build time and shipped as a slug-to-minutes map of about 1.5KB.
 *
 * Runs as part of `pnpm build`. The output is committed so a plain `astro dev`
 * works without running this first.
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'src/pages/writing';
const OUT = 'src/lib/reading-times.json';
const WPM = 220;

const times = {};
for (const file of readdirSync(DIR).filter((f) => f.endsWith('.mdx')).sort()) {
  const slug = file.replace(/\.mdx$/, '');
  const body = readFileSync(join(DIR, file), 'utf8').replace(/^---[\s\S]*?---/, '');
  const words = body.split(/\s+/).filter(Boolean).length;
  times[slug] = Math.max(1, Math.round(words / WPM));
}

writeFileSync(OUT, `${JSON.stringify(times, null, 2)}\n`);
process.stdout.write(`reading times: ${Object.keys(times).length} posts -> ${OUT}\n`);
