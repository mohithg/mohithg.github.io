/**
 * Falling-glyph rain.
 *
 * The glyph pool is HALFWIDTH katakana (U+FF66..U+FF9D) plus digits. Full-width
 * katakana occupy two terminal cells, which would desync every column and break
 * the exact-width contract, so they are deliberately excluded.
 */

import type { Effect, EffectCtx, Rng } from '../types';
import * as ansi from '../ansi';

const GLYPHS = (() => {
  let s = '';
  for (let cp = 0xff66; cp <= 0xff9d; cp += 1) s += String.fromCharCode(cp);
  return `${s}0123456789`;
})();

/** Trail tail fades to this rather than to pure black, so it reads as glass. */
const TAIL: [number, number, number] = [8, 10, 12];
const HEAD: [number, number, number] = [226, 255, 240];

type State = {
  cols: number;
  rows: number;
  /** Fractional row of each column's leading glyph. */
  head: number[];
  /** Rows per frame. */
  speed: number[];
  trail: number[];
  /** Per column, per row. Mutating in place is what makes the rain shimmer. */
  glyph: string[][];
};

let st: State | null = null;

const pick = (rng: Rng): string => GLYPHS[(rng() * GLYPHS.length) | 0];

/**
 * Viewports reach effects from a resize observer, so they can arrive fractional
 * or negative for a frame or two. Array lengths reject both, so clamp once and
 * key the cached state off the clamped value.
 */
const dim = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

function spawn(s: State, c: number, rng: Rng, initial: boolean): void {
  // Stagger the first wave across (and above) the screen so nothing arrives in a row.
  s.head[c] = initial ? -rng() * s.rows : -rng() * 12;
  s.speed[c] = 0.35 + rng() * 1.15;
  s.trail[c] = 5 + ((rng() * (s.rows * 0.7)) | 0);
}

function init(ctx: Pick<EffectCtx, 'cols' | 'rows' | 'rng'>): void {
  const cols = dim(ctx.cols);
  const rows = dim(ctx.rows);
  const s: State = { cols, rows, head: [], speed: [], trail: [], glyph: [] };

  for (let c = 0; c < cols; c += 1) {
    spawn(s, c, ctx.rng, true);
    const col: string[] = new Array(rows);
    for (let r = 0; r < rows; r += 1) col[r] = pick(ctx.rng);
    s.glyph[c] = col;
  }
  st = s;
}

function lerp(a: readonly [number, number, number], b: readonly [number, number, number], p: number): string {
  return ansi.fgRgb(
    a[0] + (b[0] - a[0]) * p,
    a[1] + (b[1] - a[1]) * p,
    a[2] + (b[2] - a[2]) * p,
  );
}

export const matrix: Effect = {
  id: 'matrix',
  label: 'digital rain',
  fps: 20,

  reset(ctx) {
    init(ctx);
  },

  render(ctx: EffectCtx): string[] {
    const cols = dim(ctx.cols);
    const rows = dim(ctx.rows);
    // Compare the clamped dims, not the raw ones, or a fractional viewport
    // would re-seed the rain on every single frame.
    if (!st || st.cols !== cols || st.rows !== rows) init(ctx);
    const s = st as State;
    if (rows <= 0) return [];
    if (cols <= 0) return new Array(rows).fill('');

    const accent = ansi.hexToRgb(ctx.theme.accent2);

    // Advance, mutate, then paint. Painting reads a settled frame.
    for (let c = 0; c < cols; c += 1) {
      s.head[c] += s.speed[c];
      if (s.head[c] - s.trail[c] > rows) spawn(s, c, ctx.rng, false);
      if (ctx.rng() < 0.22) {
        const r = (ctx.rng() * rows) | 0;
        s.glyph[c][r] = pick(ctx.rng);
      }
    }

    const lines: string[] = new Array(rows);
    for (let r = 0; r < rows; r += 1) {
      let out = '';
      let lit = false;

      for (let c = 0; c < cols; c += 1) {
        const behind = Math.floor(s.head[c]) - r;
        if (behind < 0 || behind >= s.trail[c]) {
          if (lit) {
            out += ansi.RESET;
            lit = false;
          }
          out += ' ';
          continue;
        }
        const p = 1 - behind / s.trail[c];
        out += behind === 0 ? lerp(accent, HEAD, 0.85) : lerp(TAIL, accent, p * p);
        out += s.glyph[c][r];
        lit = true;
      }
      lines[r] = ansi.exact(out, cols) + ansi.RESET;
    }
    return lines;
  },
};
