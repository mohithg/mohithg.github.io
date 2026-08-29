/**
 * Classic 3D starfield.
 *
 * Stars live in a unit cube and fly at the viewer along z. The projection is
 * sx = x/z, which is all perspective ever was. The one terminal-specific bit is
 * the aspect correction: a cell is roughly twice as tall as it is wide, so the
 * vertical projection is scaled by half or the field reads as an ellipse.
 *
 * State lives at module scope and is seeded in reset(). Every random draw comes
 * from ctx.rng, so a given seed replays frame for frame under snapshot tests.
 */

import { bgHex, fgRgb, hexToRgb, RESET } from '../ansi';
import type { Effect, EffectCtx, Rng } from '../types';

/**
 * Stars per cell. A fixed count reads as a blizzard in a 20x6 pane and as an
 * empty sky at 300x100, so the field is sized from the viewport instead.
 * Calibrated so an 80x24 frame still lands near 220 stars.
 */
const DENSITY = 0.115;
const MIN_STARS = 16;
const MAX_STARS = 800;

/** Distance travelled per frame. Tuned against fps 30, not against ctx.t. */
const SPEED = 0.014;

/** z below this has passed the viewer. */
const NEAR = 0.02;

/** Faintest to brightest. Depth picks the index. */
const RAMP = ['.', '.', '·', '+', '*', 'o', 'O', '@'] as const;

type Star = { x: number; y: number; z: number };

let stars: Star[] = [];

function starCount(cols: number, rows: number): number {
  const cells = Math.max(0, cols) * Math.max(0, rows);
  const want = Math.round(cells * DENSITY);
  return Math.max(MIN_STARS, Math.min(MAX_STARS, want));
}

function spawn(rng: Rng): Star {
  return {
    x: rng() * 2 - 1,
    y: rng() * 2 - 1,
    // Never exactly zero: z is a divisor.
    z: 0.1 + rng() * 0.9,
  };
}

/** Recycle in place so the array never reallocates mid-flight. */
function respawn(s: Star, rng: Rng): void {
  s.x = rng() * 2 - 1;
  s.y = rng() * 2 - 1;
  s.z = 1;
}

function seed(rng: Rng, want: number): void {
  stars = [];
  for (let i = 0; i < want; i++) stars.push(spawn(rng));
}

/**
 * Grow or shrink the field to `want` without disturbing the stars already in
 * flight, so a resize does not restart the animation. Stars carry unit-cube
 * coordinates rather than cell coordinates, which is why nothing else has to
 * change when cols or rows do.
 */
function refit(rng: Rng, want: number): void {
  if (stars.length === want) return;
  if (stars.length > want) {
    stars.length = want;
    return;
  }
  while (stars.length < want) stars.push(spawn(rng));
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

function render(ctx: EffectCtx): string[] {
  const { cols, rows, rng, theme } = ctx;
  if (rows <= 0) return [];

  refit(rng, starCount(cols, rows));

  if (cols <= 0) return new Array(rows).fill('');

  const [mr, mg, mb] = hexToRgb(theme.muted);
  const [fr, fg_, fb] = hexToRgb(theme.fg);
  const [ar, ag, ab] = hexToRgb(theme.accent2);

  const cells = cols * rows;
  // Three parallel grids: glyph, packed rgb (-1 for empty), and a z buffer so
  // the nearer of two stars sharing a cell wins. Priority cannot be read back
  // off the glyph: the ramp repeats '.' twice by design.
  const glyphs: string[] = new Array(cells).fill(' ');
  const colours: number[] = new Array(cells).fill(-1);
  const depth: number[] = new Array(cells).fill(Infinity);

  // True centre of the cell grid, so the vanishing point is not biased half a
  // cell right and down.
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  // Horizontal half-width in cells; the vertical scale is halved to undo 1:2.
  const scale = cols / 2;

  for (const s of stars) {
    s.z -= SPEED;
    if (s.z <= NEAR) respawn(s, rng);

    const px = Math.round(cx + (s.x / s.z) * scale);
    const py = Math.round(cy + (s.y / s.z) * scale * 0.5);

    if (px < 0 || px >= cols || py < 0 || py >= rows) {
      // Gone past the frame edge; recycle rather than track it forever.
      if (s.z < 0.55) respawn(s, rng);
      continue;
    }

    const idx = py * cols + px;
    // Nearer stars win the cell.
    if (s.z >= (depth[idx] as number)) continue;
    depth[idx] = s.z;

    // Brightness rises as z falls. Squared so the last stretch pops.
    const b = clamp01(1 - s.z);
    const near = b * b;

    glyphs[idx] = RAMP[Math.min(RAMP.length - 1, Math.floor(near * RAMP.length))] as string;

    // muted -> fg with distance, then tinted toward accent2 as it closes in.
    const tint = near * 0.6;
    const r = lerp(lerp(mr, fr, b), ar, tint);
    const g = lerp(lerp(mg, fg_, b), ag, tint);
    const bl = lerp(lerp(mb, fb, b), ab, tint);
    colours[idx] = ((r | 0) << 16) | ((g | 0) << 8) | (bl | 0);
  }

  const bg = bgHex(theme.bg);
  const out: string[] = new Array(rows);

  for (let y = 0; y < rows; y++) {
    let line = bg;
    let cur = -1;
    for (let x = 0; x < cols; x++) {
      const idx = y * cols + x;
      const c = colours[idx] as number;
      // Empty cells are spaces, which carry no foreground, so the run in
      // flight survives them and the emitter stays quiet.
      if (c >= 0 && c !== cur) {
        line += fgRgb((c >> 16) & 255, (c >> 8) & 255, c & 255);
        cur = c;
      }
      line += glyphs[idx];
    }
    out[y] = line + RESET;
  }

  return out;
}

export const starfield: Effect = {
  id: 'stars',
  label: 'starfield',
  fps: 30,
  reset: (ctx) => seed(ctx.rng, starCount(ctx.cols, ctx.rows)),
  render,
};
