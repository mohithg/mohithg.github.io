/**
 * Conway's Game of Life on a torus.
 *
 * The board is cols by rows*2 and painted with the half-block trick: '▀' takes
 * the foreground as the upper cell and the background as the lower one, which
 * buys double vertical resolution and keeps square-ish cells.
 */

import type { Effect, EffectCtx } from '../types';
import * as ansi from '../ansi';

/** Age at which a cell has fully drifted from accent2 to accent. */
const MATURE = 14;
/** Generations of frozen population before we conclude the board is stuck. */
const STALL = 26;

type State = {
  w: number;
  h: number;
  cell: Uint8Array;
  age: Uint16Array;
  next: Uint8Array;
  nextAge: Uint16Array;
  pop: number;
  samePopFor: number;
};

let st: State | null = null;

/**
 * Viewports reach effects from a resize observer, so they can arrive fractional
 * or negative for a frame or two. TypedArray lengths reject both, so clamp once
 * and key the cached board off the clamped value.
 */
const dim = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

function seed(s: State, rng: () => number, density: number): void {
  for (let i = 0; i < s.cell.length; i += 1) {
    const live = rng() < density ? 1 : 0;
    s.cell[i] = live;
    s.age[i] = live;
  }
}

function init(ctx: Pick<EffectCtx, 'cols' | 'rows' | 'rng'>): void {
  const w = dim(ctx.cols);
  const h = dim(ctx.rows) * 2;
  const n = w * h;
  const s: State = {
    w,
    h,
    cell: new Uint8Array(n),
    age: new Uint16Array(n),
    next: new Uint8Array(n),
    nextAge: new Uint16Array(n),
    pop: -1,
    samePopFor: 0,
  };
  seed(s, ctx.rng, 0.22);
  st = s;
}

/** Drop a live blob somewhere random. Cheaper than reseeding, and it looks alive. */
function inject(s: State, rng: () => number): void {
  const bw = Math.max(3, Math.min(s.w, 14));
  const bh = Math.max(3, Math.min(s.h, 14));
  const x0 = (rng() * s.w) | 0;
  const y0 = (rng() * s.h) | 0;
  for (let dy = 0; dy < bh; dy += 1) {
    for (let dx = 0; dx < bw; dx += 1) {
      const x = (x0 + dx) % s.w;
      const y = (y0 + dy) % s.h;
      const i = y * s.w + x;
      const live = rng() < 0.45 ? 1 : 0;
      s.cell[i] = live;
      s.age[i] = live;
    }
  }
  s.samePopFor = 0;
}

function step(s: State): void {
  const { w, h, cell, age, next, nextAge } = s;
  let pop = 0;

  for (let y = 0; y < h; y += 1) {
    const up = ((y - 1 + h) % h) * w;
    const mid = y * w;
    const dn = ((y + 1) % h) * w;

    for (let x = 0; x < w; x += 1) {
      const l = (x - 1 + w) % w;
      const r = (x + 1) % w;
      const n =
        cell[up + l] + cell[up + x] + cell[up + r] +
        cell[mid + l] + cell[mid + r] +
        cell[dn + l] + cell[dn + x] + cell[dn + r];

      const i = mid + x;
      const alive = cell[i] === 1 ? n === 2 || n === 3 : n === 3;
      next[i] = alive ? 1 : 0;
      nextAge[i] = alive ? Math.min(MATURE, age[i] + 1) : 0;
      if (alive) pop += 1;
    }
  }
  cell.set(next);
  age.set(nextAge);

  s.samePopFor = pop === s.pop ? s.samePopFor + 1 : 0;
  s.pop = pop;
}

export const life: Effect = {
  id: 'life',
  label: 'game of life',
  fps: 12,

  reset(ctx) {
    init(ctx);
  },

  render(ctx: EffectCtx): string[] {
    const cols = dim(ctx.cols);
    const rows = dim(ctx.rows);
    // Compare the clamped dims, not the raw ones, or a fractional viewport
    // would reallocate and reseed the board on every single frame.
    if (!st || st.w !== cols || st.h !== rows * 2) init(ctx);
    const s = st as State;
    if (rows <= 0) return [];
    if (s.w <= 0) return new Array(rows).fill('');

    step(s);
    if (s.samePopFor >= STALL) inject(s, ctx.rng);

    const young = ansi.hexToRgb(ctx.theme.accent2);
    const old = ansi.hexToRgb(ctx.theme.accent);
    const bg = ansi.hexToRgb(ctx.theme.bg);
    const dead = (bg[0] << 16) | (bg[1] << 8) | bg[2];

    /** Packed 0xRRGGBB, so a run of same-coloured cells is one integer compare. */
    const shade = (i: number): number => {
      if (s.cell[i] === 0) return dead;
      const p = s.age[i] / MATURE;
      return (
        (((young[0] + (old[0] - young[0]) * p) | 0) << 16) |
        (((young[1] + (old[1] - young[1]) * p) | 0) << 8) |
        ((young[2] + (old[2] - young[2]) * p) | 0)
      );
    };

    const lines: string[] = new Array(rows);
    for (let row = 0; row < rows; row += 1) {
      const top = row * 2 * s.w;
      const bot = (row * 2 + 1) * s.w;
      // Re-emitting both truecolor sequences per cell costs about a megabyte a
      // frame at 300x100, and every dead cell shares one colour, so only emit
      // on a change. Each line opens after a RESET, so a run cannot inherit.
      let lastFg = -1;
      let lastBg = -1;
      let out = '';
      for (let x = 0; x < s.w; x += 1) {
        const u = shade(top + x);
        const d = shade(bot + x);
        if (u !== lastFg) {
          out += ansi.fgRgb(u >> 16, (u >> 8) & 255, u & 255);
          lastFg = u;
        }
        if (d !== lastBg) {
          out += ansi.bgRgb(d >> 16, (d >> 8) & 255, d & 255);
          lastBg = d;
        }
        out += ansi.HALF.upper;
      }
      lines[row] = ansi.exact(out, s.w) + ansi.RESET;
    }
    return lines;
  },
};
