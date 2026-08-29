/**
 * Doom fire.
 *
 * The heat buffer runs at double vertical resolution (cols by rows*2) and each
 * output row is a single upper half-block: foreground is the upper pixel,
 * background is the lower one. That is the one place the block-glyph ban is
 * lifted, because the payoff is twice the vertical detail for the same cells.
 */

import { fgRgb, bgRgb, RESET, HALF, exact } from '../ansi';
import type { Effect, EffectCtx } from '../types';

/**
 * The canonical 37-entry Doom palette: black, dark red, red, orange, yellow,
 * white. Heat indexes straight into this, so the buffer never stores colour.
 */
const PALETTE: readonly (readonly [number, number, number])[] = [
  [0x07, 0x07, 0x07],
  [0x1f, 0x07, 0x07],
  [0x2f, 0x0f, 0x07],
  [0x47, 0x0f, 0x07],
  [0x57, 0x17, 0x07],
  [0x67, 0x1f, 0x07],
  [0x77, 0x1f, 0x07],
  [0x8f, 0x27, 0x07],
  [0x9f, 0x2f, 0x07],
  [0xaf, 0x3f, 0x07],
  [0xbf, 0x47, 0x07],
  [0xc7, 0x47, 0x07],
  [0xdf, 0x4f, 0x07],
  [0xdf, 0x57, 0x07],
  [0xdf, 0x57, 0x07],
  [0xd7, 0x5f, 0x07],
  [0xd7, 0x5f, 0x07],
  [0xd7, 0x67, 0x0f],
  [0xcf, 0x6f, 0x0f],
  [0xcf, 0x77, 0x0f],
  [0xcf, 0x7f, 0x0f],
  [0xcf, 0x87, 0x17],
  [0xc7, 0x87, 0x17],
  [0xc7, 0x8f, 0x17],
  [0xc7, 0x97, 0x1f],
  [0xbf, 0x9f, 0x1f],
  [0xbf, 0x9f, 0x1f],
  [0xbf, 0xa7, 0x27],
  [0xbf, 0xa7, 0x27],
  [0xbf, 0xaf, 0x2f],
  [0xb7, 0xaf, 0x2f],
  [0xb7, 0xb7, 0x2f],
  [0xb7, 0xb7, 0x37],
  [0xcf, 0xcf, 0x6f],
  [0xdf, 0xdf, 0x9f],
  [0xef, 0xef, 0xc7],
  [0xff, 0xff, 0xff],
];

const MAX_HEAT = PALETTE.length - 1;

/** Flames burn out roughly this far up the buffer, at every viewport size. */
const BURN_FRACTION = 0.62;

/**
 * Viewport dimensions reach an effect from a browser fit calculation or a
 * Worker query string, so neither integrality nor finiteness is guaranteed.
 * A fractional width silently makes every buffer index fractional, and every
 * read then misses, which paints the whole fire black rather than crashing.
 */
function dim(n: number, min: number): number {
  return Number.isFinite(n) ? Math.max(min, Math.floor(n)) : min;
}

// Module-scoped so the fire survives between frames. The driver owns lifetime;
// a size change reallocates on the next render.
let heat: Uint8Array = new Uint8Array(0);
let bufCols = 0;
let bufRows = 0;

function allocate(cols: number, rows: number): void {
  bufCols = dim(cols, 1);
  bufRows = dim(rows, 1) * 2;
  heat = new Uint8Array(bufCols * bufRows);
  // Bottom row is the fire source and stays pinned at maximum heat.
  heat.fill(MAX_HEAT, (bufRows - 1) * bufCols);
}

/**
 * One pass of the classic algorithm: every pixel pulls from the row below with
 * a horizontal jitter and a random decay, which is what gives the flame its lick
 * without any per-pixel state.
 */
function spread(rng: () => number): void {
  // The original ran on a 168-pixel-tall buffer, where a decay of zero or one
  // per row burned out before the top. A terminal buffer is anywhere from 12 to
  // 200 pixel rows, so the decay has to track the height: mean heat lost per row
  // such that MAX_HEAT reaches zero after BURN_FRACTION of the buffer. Rounding
  // that mean to a whole number floods short viewports and strands the flame in
  // a thin strip at the bottom of tall ones, so it stays fractional and the draw
  // below picks the distribution that reproduces it.
  const mean = MAX_HEAT / (bufRows * BURN_FRACTION);

  for (let y = bufRows - 1; y > 0; y--) {
    const below = y * bufCols;
    const above = below - bufCols;
    for (let x = 0; x < bufCols; x++) {
      const src = heat[below + x] ?? 0;
      if (src === 0) {
        heat[above + x] = 0;
        continue;
      }
      // Jitter left or right by one, clamped so the flame never wraps around
      // the screen edge into the opposite column.
      let dst = x + ((rng() * 3) | 0) - 1;
      if (dst < 0) dst = 0;
      else if (dst >= bufCols) dst = bufCols - 1;
      // Below half a step a uniform draw can only round to zero, so switch to a
      // coin flip that lands on one with probability `mean`. Either branch costs
      // exactly one rng draw, which keeps the per-frame draw count stable.
      const decay = mean < 0.5 ? (rng() < mean ? 1 : 0) : (rng() * (mean * 2 + 1)) | 0;
      heat[above + dst] = src > decay ? src - decay : 0;
    }
  }
}

function render(ctx: EffectCtx): string[] {
  const cols = dim(ctx.cols, 0);
  const rows = dim(ctx.rows, 0);
  // Re-check the size every frame so a resize is absorbed without the driver
  // having to call reset().
  if (bufCols !== Math.max(1, cols) || bufRows !== Math.max(1, rows) * 2) {
    allocate(cols, rows);
  }
  spread(ctx.rng);

  const lines: string[] = [];
  for (let row = 0; row < rows; row++) {
    const top = row * 2 * bufCols;
    const bottom = top + bufCols;
    let out = '';
    let lastFg = -1;
    let lastBg = -1;
    for (let x = 0; x < cols; x++) {
      const u = heat[top + x] ?? 0;
      const l = heat[bottom + x] ?? 0;
      // Only re-emit SGR when the colour actually changes; long runs of cold
      // sky are the common case and this keeps the frame string small.
      if (u !== lastFg) {
        const [r, g, b] = PALETTE[u];
        out += fgRgb(r, g, b);
        lastFg = u;
      }
      if (l !== lastBg) {
        const [r, g, b] = PALETTE[l];
        out += bgRgb(r, g, b);
        lastBg = l;
      }
      out += HALF.upper;
    }
    lines.push(exact(out, cols) + RESET);
  }
  return lines;
}

export const fire: Effect = {
  id: 'fire',
  label: 'doom fire',
  fps: 30,
  reset: ({ cols, rows }) => allocate(cols, rows),
  render,
};
