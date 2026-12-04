import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreAnswers } from '../src/lib/ai-native/score';
import { encodeShare, decodeShare } from '../src/lib/ai-native/share';
import { LEVELS, DIMENSIONS, tagLevel, tagDimension, type DimensionId, type LevelId } from '../src/lib/ai-native/model';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { QUESTIONS } from '../src/lib/ai-native/questions';
import { MOVES, nextMoves } from '../src/lib/ai-native/moves';
import { linksByDimension, moveLinks, cardLinks } from '../src/lib/ai-native/links';

// UNPUBLISHED_SLUGS_FILE optionally names a local list of slugs, one per line.
// Without it, the source check below skips.
const SLUGS_FILE = process.env.UNPUBLISHED_SLUGS_FILE;
const NO_SLUGS_FILE = SLUGS_FILE ? false : 'UNPUBLISHED_SLUGS_FILE is not set';
const liveSlugs = () => new Set(readdirSync('src/pages/writing').filter((f) => f.endsWith('.mdx')).map((f) => f.slice(0, -4)));
/** Listed slugs with no page in src/pages/writing. A set but missing file fails the test rather than skipping it. */
function unpublishedSlugs(): string[] {
  const live = liveSlugs();
  const listed = readFileSync(SLUGS_FILE!, 'utf8').split('\n').map((l) => l.trim());
  return [...new Set(listed.filter((slug) => slug && !live.has(slug)))];
}
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === join('src', 'pages', 'writing')) return [];
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });
}

const IDS = ['knowledge', 'gates', 'parallelism', 'autonomy', 'reach', 'control'] as const;
// one question per dimension; answer = the wanted dimension score
const QS = IDS.map((d) => ({ id: d, dimension: d as DimensionId }));
const ans = (dims: Record<string, number>) => dims as Record<string, LevelId>;
const all = (n: number) => Object.fromEntries(IDS.map((d) => [d, n])) as Record<DimensionId, number>;

test('scoreAnswers: extremes', () => {
  const lo = scoreAnswers(ans(all(0)), QS);
  assert.equal(lo.overall, 0);
  assert.equal(lo.cappedBy, null);
  const hi = scoreAnswers(ans(all(5)), QS);
  assert.equal(hi.overall, 5);
  assert.equal(hi.cappedBy, null);
});

test('scoreAnswers: cap equals base, not capped', () => {
  const r = scoreAnswers(ans({ knowledge: 4, gates: 1.5, parallelism: 2.5, autonomy: 2, reach: 1, control: 3 }), QS);
  assert.equal(r.overall, 2);
  assert.equal(r.cappedBy, null);
});

test('scoreAnswers: weakest dimension caps', () => {
  const r = scoreAnswers(ans({ ...all(5), gates: 1 }), QS);
  assert.equal(r.overall, 2);
  assert.equal(r.cappedBy, 'gates');
});

test('scoreAnswers: ties pick first in fixed order', () => {
  const r = scoreAnswers(ans({ ...all(5), gates: 1, reach: 1 }), QS);
  assert.equal(r.cappedBy, 'gates');
});

test('scoreAnswers: mean rounded to one decimal', () => {
  const qs = [
    { id: 'a', dimension: 'knowledge' as const },
    { id: 'b', dimension: 'knowledge' as const },
  ];
  const r = scoreAnswers({ a: 2, b: 3 }, qs);
  assert.equal(r.dims.knowledge, 2.5);
});

test('share: round trip and format', () => {
  const d = { knowledge: 4, gates: 1.5, parallelism: 2.5, autonomy: 2, reach: 0, control: 5 };
  assert.deepEqual(decodeShare(encodeShare(d)), d);
  assert.equal(encodeShare(all(2.5)), 'v1555555');
  assert.deepEqual(decodeShare('#v1555555'), all(2.5));
});

test('share: rejects malformed hashes', () => {
  for (const h of ['', '#', '#zz', '#v1555', '#v9555555', '#v155555b', '#v1555555x']) {
    assert.equal(decodeShare(h), null, h);
  }
});

test('tagLevel: only the first tag counts, by dimension', () => {
  assert.equal(tagLevel(['gates', 'rules']), 3);
  assert.equal(tagLevel(['rules', 'gates']), null);
  assert.equal(tagLevel(undefined), null);
  assert.equal(tagLevel(['reach']), 5);
  assert.equal(tagLevel(['parallelism']), 4);
  assert.equal(tagLevel(['parallelism', 'multi-agent']), 4);
  assert.equal(tagDimension(['orchestration', 'gates']), null);
  assert.equal(tagDimension(['knowledge', 'memory']), 'knowledge');
  assert.equal(tagDimension(['evals']), null);
});

test('levels and dimensions', () => {
  assert.equal(LEVELS.length, 6);
  assert.equal(LEVELS[5].wall, null);
  for (const l of LEVELS.slice(0, 5)) assert.ok(l.wall && l.wall.length > 0);
  assert.deepEqual(LEVELS.map((l) => l.name), ['Autocomplete', 'Chat on the side', 'Codified', 'Gated', 'Fleet', 'Company OS']);
  LEVELS.forEach((l, i) => assert.equal(l.id, i));
  assert.deepEqual(DIMENSIONS.map((d) => d.id), [...IDS]);
});

const LEVEL_IDS = [0, 1, 2, 3, 4, 5] as const;
// a worked example: reach 1, gates 1.5 and autonomy 2 are the three weakest
const EXAMPLE = {
  overall: 2 as LevelId,
  dims: { knowledge: 4, gates: 1.5, parallelism: 2.5, autonomy: 2, reach: 1, control: 3 },
  cappedBy: null,
};

test('questions: twelve, two per dimension, grouped in dimension order', () => {
  assert.equal(QUESTIONS.length, 12);
  assert.deepEqual(QUESTIONS.map((q) => q.dimension), IDS.flatMap((d) => [d, d]));
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, 12);
});

test('questions: four answers each, with one L0 and one L5', () => {
  for (const q of QUESTIONS) {
    assert.ok(q.prompt.trim().length > 0, q.id);
    assert.equal(q.answers.length, 4, q.id);
    const levels = q.answers.map((a) => a.level);
    assert.equal(new Set(levels).size, 4, `${q.id}: levels repeat`);
    assert.equal(levels.filter((l) => l === 0).length, 1, `${q.id}: L0`);
    assert.equal(levels.filter((l) => l === 5).length, 1, `${q.id}: L5`);
    for (const a of q.answers) assert.ok(a.text.trim().length > 0, q.id);
    assert.equal(new Set(q.answers.map((a) => a.text)).size, 4, `${q.id}: texts repeat`);
  }
});

test('questions: each dimension covers every level', () => {
  for (const d of IDS) {
    const levels = QUESTIONS.filter((q) => q.dimension === d).flatMap((q) => q.answers.map((a) => a.level));
    assert.deepEqual([...new Set(levels)].sort(), [...LEVEL_IDS], d);
  }
});

test('questions: answers are not sorted by level', () => {
  for (const q of QUESTIONS) {
    const levels = q.answers.map((a) => a.level);
    const asc = [...levels].sort((a, b) => a - b);
    assert.notDeepEqual(levels, asc, `${q.id}: ascending`);
    assert.notDeepEqual(levels, asc.reverse(), `${q.id}: descending`);
  }
});

test('questions: lowest answers score L0 and highest score L5', () => {
  const pick = (level: LevelId) => Object.fromEntries(QUESTIONS.map((q) => [q.id, level]));
  assert.equal(scoreAnswers(pick(0), QUESTIONS).overall, 0);
  assert.equal(scoreAnswers(pick(5), QUESTIONS).overall, 5);
});

test('questions: picking the longest answer every time scores L2 or lower', () => {
  // ties go to the higher level, the worst case for this check
  const longest = Object.fromEntries(
    QUESTIONS.map((q) => {
      const max = Math.max(...q.answers.map((a) => a.text.length));
      const level = Math.max(...q.answers.filter((a) => a.text.length === max).map((a) => a.level));
      return [q.id, level as LevelId];
    }),
  );
  assert.ok(scoreAnswers(longest, QUESTIONS).overall <= 2);
  const l5Longest = QUESTIONS.filter((q) => longest[q.id] === 5).length;
  assert.ok(l5Longest <= 2, `L5 is the longest answer in ${l5Longest} questions`);
});

test('questions: no three-word phrase repeats across more than two L0 or L5 answers', () => {
  for (const level of [0, 5] as const) {
    const seen = new Map<string, number>();
    for (const q of QUESTIONS) {
      const text = q.answers.find((a) => a.level === level)!.text;
      const words = text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
      const grams = new Set(words.slice(0, -2).map((_, i) => words.slice(i, i + 3).join(' ')));
      for (const g of grams) seen.set(g, (seen.get(g) ?? 0) + 1);
    }
    for (const [gram, n] of seen) assert.ok(n <= 2, `L${level}: "${gram}" is in ${n} answers`);
  }
});

test('questions: an L5 answer is listed first somewhere', () => {
  assert.ok(QUESTIONS.some((q) => q.answers[0].level === 5));
});

test('moves: text for every dimension and level', () => {
  for (const d of IDS) {
    for (const l of LEVEL_IDS) assert.ok(MOVES[d][l].trim().length > 0, `${d} L${l}`);
    assert.match(MOVES[d][5], /^Hold the line/, d);
  }
});

test('nextMoves: three weakest dimensions, linked only where a live post matches', () => {
  const moves = nextMoves(EXAMPLE, { gates: '/writing/a-gates-post' });
  assert.deepEqual(moves.map((m) => m.dimension), ['reach', 'gates', 'autonomy']);
  assert.equal(moves[0].text, MOVES.reach[1]);
  assert.equal(moves[1].text, MOVES.gates[1]);
  assert.equal(moves[2].text, MOVES.autonomy[2]);
  assert.equal(moves[1].href, '/writing/a-gates-post');
  assert.equal(moves[0].href, undefined);
  assert.ok(!('href' in moves[2]));
  const top = nextMoves({ overall: 5 as LevelId, dims: all(5), cappedBy: null }, {});
  assert.deepEqual(top.map((m) => m.dimension), ['knowledge', 'gates', 'parallelism']);
  for (const m of top) assert.equal(m.href, undefined);
});

test('links: posts match by the dimension of their first tag, oldest first, never from the future', () => {
  const posts = [
    { slug: 'b', tags: ['parallelism', 'multi-agent'], publishDate: '2026-02-01' },
    { slug: 'a', tags: ['parallelism'], publishDate: '2026-01-01' },
    { slug: 'c', tags: ['gates'], publishDate: '2026-03-01' },
    { slug: 'later', tags: ['knowledge'], publishDate: '2099-01-01' },
    { slug: 'untagged', publishDate: '2026-01-01' },
    { slug: 'other', tags: ['evals', 'gates'], publishDate: '2026-01-01' },
  ];
  const byDim = linksByDimension(posts, '2026-12-05');
  assert.deepEqual(byDim, { parallelism: ['/writing/a', '/writing/b'], gates: ['/writing/c'] });
  assert.deepEqual(moveLinks(byDim), { parallelism: '/writing/a', gates: '/writing/c' });
  const cards = (['parallelism', 'parallelism', 'parallelism', 'gates', 'reach'] as const).map((dimension) => ({ dimension }));
  assert.deepEqual(cardLinks(cards, byDim), ['/writing/a', '/writing/b', '/writing/a', '/writing/c', undefined]);
});

test('source: listed slugs appear only in their own pages', { skip: NO_SLUGS_FILE }, () => {
  const slugs = unpublishedSlugs();
  assert.ok(slugs.length > 0, 'the slug list should not be empty');
  for (const file of sourceFiles('src')) {
    const text = readFileSync(file, 'utf8');
    for (const slug of slugs) assert.ok(!text.includes(slug), `${file} names ${slug}`);
  }
});

import { hexPoints, hexPath } from '../src/lib/ai-native/fingerprint.mjs';

test('hexPoints: full values, first vertex at top, clockwise', () => {
  const p = hexPoints([5, 5, 5, 5, 5, 5], 100, 0, 0);
  assert.equal(p.length, 6);
  assert.ok(Math.abs(p[0][0]) < 1e-9 && Math.abs(p[0][1] + 100) < 1e-9);
  assert.ok(Math.abs(p[1][0] - 86.6) < 0.1 && Math.abs(p[1][1] + 50) < 0.1);
});

test('hexPoints: zeros collapse to the centre, offsets apply', () => {
  for (const [x, y] of hexPoints([0, 0, 0, 0, 0, 0], 100, 0, 0)) {
    assert.ok(Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9);
  }
  const q = hexPoints([0, 0, 0, 0, 0, 0], 100, 10, 20);
  assert.deepEqual(q[3].map(Math.round), [10, 20]);
});

test('hexPath: closed SVG path', () => {
  const d = hexPath([1, 2, 3, 4, 5, 0], 100, 50, 50);
  assert.ok(d.startsWith('M'));
  assert.ok(d.endsWith('Z'));
});

import { levelHeadline, LEVEL_MAX_CHARS, LEVEL_MAX_BODY_LINES } from '../src/lib/ai-native/og-lines.mjs';

test('level card headlines fit the text column left of the hexagon', () => {
  for (const lv of LEVELS) {
    const lines = levelHeadline(lv);
    assert.ok(lines.length - 1 <= LEVEL_MAX_BODY_LINES, `L${lv.id} wraps to ${lines.length - 1} body lines`);
    for (const l of lines) assert.ok(l.length <= LEVEL_MAX_CHARS, `L${lv.id} line too long: "${l}"`);
  }
});

// ── Level system: pure parts only, pixi.js is never loaded here ──
import { levelState } from '../src/components/ai-native/level-scene';
import {
  VARIANTS,
  PARTICLE_CAPS,
  particleBudget,
  loopProgress,
  loopSeed,
  sceneGeometry,
  sceneParams,
  posterSvg,
} from '../src/components/ai-native/level-layout';

test('levelState: ends', () => {
  assert.deepEqual(levelState(0), { lattice: 0, gates: 0, lanes: 1, satellites: 0 });
  assert.deepEqual(levelState(5), { lattice: 1, gates: 1, lanes: 12, satellites: 1 });
});

test('levelState: interpolates between levels', () => {
  assert.equal(levelState(2.5).gates, 0.5);
  assert.equal(levelState(1.5).lattice, 0.5);
  assert.equal(levelState(3.5).lanes, 6.5);
  assert.equal(levelState(4.25).satellites, 0.25);
});

test('levelState: monotonic non-decreasing at steps of 0.25', () => {
  let prev = levelState(0);
  for (let p = 0.25; p <= 5; p += 0.25) {
    const cur = levelState(p);
    for (const k of ['lattice', 'gates', 'lanes', 'satellites'] as const) {
      assert.ok(cur[k] >= prev[k], `${k} dropped at ${p}`);
    }
    prev = cur;
  }
});

test('levelState: clamps out-of-range and non-finite progress', () => {
  assert.deepEqual(levelState(-1), levelState(0));
  assert.deepEqual(levelState(9), levelState(5));
  assert.deepEqual(levelState(Number.NaN), levelState(0));
});

test('level system: pixi.js is only ever imported dynamically', () => {
  const dir = 'src/components/ai-native/';
  const staticImport = /^\s*import\s+(?!type\b)[^;]*['"]pixi\.js['"]/m;
  for (const f of ['level-scene.ts', 'level-layout.ts', 'LevelSystem.tsx']) {
    assert.ok(!staticImport.test(readFileSync(dir + f, 'utf8')), `${f} imports pixi.js statically`);
  }
  // pixi comes through pixi-kit, a trimmed entry, loaded inside createLevelScene only.
  const scene = readFileSync(dir + 'level-scene.ts', 'utf8');
  assert.ok(!/import\(\s*['"]pixi\.js/.test(scene), 'level-scene imports the whole of pixi.js');
  assert.equal(scene.split("import('./pixi-kit')").length - 1, 2, 'one dynamic import of pixi-kit, plus its type');
  const start = scene.indexOf('export async function createLevelScene');
  const end = scene.indexOf('\nfunction buildScene');
  const at = scene.indexOf("await import('./pixi-kit')");
  assert.ok(start > 0 && at > start && at < end, 'the import sits inside createLevelScene');
  assert.match(scene, /skipExtensionImports: true/);
  for (const f of ['level-scene.ts', 'level-layout.ts', 'LevelSystem.tsx']) {
    assert.ok(!/^\s*import\s+(?!type\b)[^;]*pixi-kit['"]/m.test(readFileSync(dir + f, 'utf8')), `${f} imports pixi-kit statically`);
  }
  const kit = readFileSync(dir + 'pixi-kit.ts', 'utf8');
  for (const part of ['pixi.js/app', 'pixi.js/graphics', 'pixi.js/particle-container']) assert.ok(kit.includes(`import '${part}'`));
  assert.ok(!/export \*/.test(kit), 'pixi-kit re-exports names, never the whole library');
  // The wrapper reaches the scene module lazily too, so its chunk stays small.
  const wrapper = readFileSync(dir + 'LevelSystem.tsx', 'utf8');
  assert.ok(!/^\s*import\s+(?!type\b)[^;]*level-scene['"]/m.test(wrapper), 'LevelSystem imports level-scene statically');
  assert.match(wrapper, /import\('\.\/level-scene'\)/);
});

test('level system: particle budgets stay under the caps', () => {
  assert.deepEqual(PARTICLE_CAPS, { strip: 300, hero: 1500, result: 800 });
  for (const v of VARIANTS) {
    const b = particleBudget(v);
    const total = Object.values(b).reduce((a, n) => a + n, 0);
    assert.ok(total <= PARTICLE_CAPS[v], `${v} budget ${total} over ${PARTICLE_CAPS[v]}`);
    assert.ok(total > PARTICLE_CAPS[v] * 0.6, `${v} budget ${total} wastes the cap`);
  }
});

test('level system: geometry has six satellites, twelve gated lanes, all inside the frame', () => {
  for (const v of VARIANTS) {
    const g = sceneGeometry(v);
    assert.equal(g.satellites.length, 6);
    assert.equal(g.routes.length, 12);
    assert.equal(g.gates.length, 12);
    assert.equal(g.nodes.length, 19);
    assert.equal(g.edges.length, 42);
    for (const s of g.satellites) {
      const [x, y] = g.project(s.x, s.y);
      assert.ok(x > 0 && x < g.width && y > 0 && y < g.height, `${v} satellite outside frame`);
    }
  }
});

test('level system: scene params follow progress and dims', () => {
  const p0 = sceneParams(0, null);
  assert.ok(p0.nodes.every((n) => n === 0) && p0.gates.every((n) => n === 0) && p0.sats.every((n) => n === 0));
  assert.equal(p0.flow, 0);
  const p3 = sceneParams(3, null);
  assert.ok(p3.nodes.every((n) => n === 1) && p3.gates.every((n) => n === 1));
  assert.equal(p3.lanes.filter((n) => n > 0).length, 1);
  const p5 = sceneParams(5, null);
  assert.ok(p5.lanes.every((n) => n === 1) && p5.sats.every((n) => n === 1) && p5.reach.every((n) => n === 1));
  // dims light the six satellites in DIMENSIONS order, even below L5
  const dims = { knowledge: 5, gates: 0, parallelism: 2.5, autonomy: 5, reach: 0, control: 5 } as Record<DimensionId, number>;
  const r = sceneParams(2, dims);
  assert.ok(r.sats.every((n) => n === 1));
  assert.ok(r.reach.every((n) => n === 0));
  assert.deepEqual(r.strength, [1, 0, 0.5, 1, 0, 1]);
  assert.deepEqual(sceneParams(5, null).strength, [1, 1, 1, 1, 1, 1]);
});

test('level system: loop goes 0 to 5 and back in 20 s, holding at each level', () => {
  assert.equal(loopProgress(0), 0);
  assert.equal(loopProgress(10), 5);
  assert.equal(loopProgress(20), 0);
  assert.equal(loopProgress(43), loopProgress(3));
  for (let t = 0; t <= 20; t += 0.05) {
    const p = loopProgress(t);
    assert.ok(p >= 0 && p <= 5);
    if (t > 0.05 && t < 9.95) assert.ok(p >= loopProgress(t - 0.05) - 1e-9, `drops at ${t}`);
  }
  // holds: a level stays put for a while around each 2 s boundary
  assert.equal(loopProgress(2.0), 1);
  assert.equal(loopProgress(2.3), 1);
  assert.equal(loopProgress(12.3), 4);
});

test('level system: a loop seeded with a progress starts on that level', () => {
  for (let i = 0; i <= 5; i++) assert.equal(loopProgress(loopSeed(i)), i);
  assert.equal(loopProgress(loopSeed(2.6)), 3);
  assert.equal(loopProgress(loopSeed(-4)), 0);
  assert.equal(loopProgress(loopSeed(Number.NaN)), 0);
  // and it is on the way up, so the next level follows
  assert.ok(loopProgress(loopSeed(3) + 1.5) > 3);
});

test('level system: every poster gets its own gradient ids', () => {
  const a = posterSvg({ progress: 5, variant: 'hero' });
  const b = posterSvg({ progress: 5, variant: 'hero' });
  const ids = (svg: string) => [...svg.matchAll(/<radialGradient id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids(a).length, 6);
  assert.ok(ids(a).every((id) => !ids(b).includes(id)), 'two posters share a gradient id');
  for (const svg of [a, b]) {
    const own = new Set(ids(svg));
    for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(own.has(m[1]), `dangling ${m[1]}`);
  }
  const fixed = posterSvg({ progress: 5, variant: 'hero', uid: ':r1:' });
  assert.deepEqual(ids(fixed), ids(posterSvg({ progress: 5, variant: 'hero', uid: ':r1:' })));
  assert.ok(ids(fixed).every((id) => /^lp-r1-/.test(id)));
});

test('level system: poster svg is well-formed for every variant and level', () => {
  for (const v of VARIANTS) {
    for (const p of [0, 1, 2, 3, 4, 5, 2.6]) {
      const svg = posterSvg({ progress: p, variant: v });
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
      assert.ok(!/NaN|undefined|Infinity/.test(svg), `${v}@${p} has a bad number`);
      const g = sceneGeometry(v);
      assert.ok(svg.includes(`viewBox="0 0 ${g.width} ${g.height}"`));
    }
  }
  const lone = posterSvg({ progress: 0, variant: 'hero' });
  const full = posterSvg({ progress: 5, variant: 'hero' });
  assert.ok(full.length > lone.length * 2, 'L5 poster draws far more than L0');
});

import { resultFromDims } from '../src/lib/ai-native/score';

test('resultFromDims matches scoreAnswers on the same dimension scores', () => {
  const dims = decodeShare('#v1835426')!;
  const r = resultFromDims(dims);
  assert.equal(r.overall, 2);
  assert.equal(r.cappedBy, null);
  assert.deepEqual(r.dims, dims);
  // Equivalent answers: one question per dimension at the dimension's score is not
  // possible for half points, so use two per dimension where needed.
  const qs = DIMENSIONS.flatMap((d) => [
    { id: `${d.id}-a`, dimension: d.id },
    { id: `${d.id}-b`, dimension: d.id },
  ]);
  const answers: Record<string, LevelId> = {};
  for (const d of DIMENSIONS) {
    const v = dims[d.id] * 2;
    answers[`${d.id}-a`] = Math.ceil(v / 2) as LevelId;
    answers[`${d.id}-b`] = Math.floor(v / 2) as LevelId;
  }
  assert.deepEqual(resultFromDims(scoreAnswers(answers, qs).dims), scoreAnswers(answers, qs));
});

test('resultFromDims reports the capping dimension', () => {
  const r = resultFromDims({ knowledge: 5, gates: 0.5, parallelism: 5, autonomy: 5, reach: 5, control: 5 });
  assert.equal(r.overall, 1);
  assert.equal(r.cappedBy, 'gates');
});

import { PROOF } from '../src/lib/ai-native/proof';

test('proof: six items, a dimension each, no digits', () => {
  assert.equal(PROOF.length, 6);
  for (const p of PROOF) {
    assert.ok((IDS as readonly string[]).includes(p.dimension), p.title);
    assert.ok(!('slug' in p), `${p.title}: proof cards carry no slug`);
    for (const field of [p.title, p.claim, p.prevents]) {
      assert.ok(field.trim().length > 0, p.title);
      assert.doesNotMatch(field, /\d/, `${p.title}: no numbers in proof`);
    }
  }
});

import { levelAt, RAMP_START, RAMP_END } from '../src/components/ai-native/ladder-progress';

test('scroll ladder: a panel owns its level from its top, and the next level arrives before the next panel', () => {
  const tops = [1000, 1700, 2400, 3100, 3800, 4500];
  assert.equal(levelAt(0, tops), 0);
  assert.equal(levelAt(99999, tops), 5);
  for (let k = 0; k < 6; k++) assert.equal(levelAt(tops[k], tops), k, `anchor l${k}`);
  // rests on the level until the wall, then is fully on the next one before the next panel starts
  assert.equal(levelAt(1000 + 700 * (RAMP_START - 0.01), tops), 0);
  assert.equal(levelAt(1000 + 700 * RAMP_END, tops), 1);
  const mid = levelAt(1000 + 700 * ((RAMP_START + RAMP_END) / 2), tops);
  assert.ok(Math.abs(mid - 0.5) < 1e-9);
  let prev = 0;
  for (let y = 900; y <= 4600; y += 7) {
    const v = levelAt(y, tops);
    assert.ok(v >= prev, `monotonic at ${y}`);
    prev = v;
  }
  assert.equal(levelAt(500, []), 0);
});
