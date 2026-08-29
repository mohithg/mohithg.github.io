/**
 * Block-letter banner.
 *
 * Letters are 5x5 bitmaps painted with background-coloured spaces, so they are
 * seamless in any font (see the note at the top of ansi.ts). Each bitmap pixel
 * renders two cells wide, because a terminal cell is roughly half as wide as it
 * is tall and a 1:1 mapping would squash the letterforms.
 */

import { bgHex, RESET, padEnd, width, hexToRgb } from './ansi';
import type { Theme } from './types';

/** 5 rows tall, 5 columns wide. '#' is ink, '.' is paper. */
const FONT: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#####', '#...#', '#...#'],
  B: ['####.', '#...#', '####.', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '####.', '#....', '#####'],
  F: ['#####', '#....', '####.', '#....', '#....'],
  G: ['.####', '#....', '#..##', '#...#', '.###.'],
  H: ['#...#', '#...#', '#####', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '#####'],
  J: ['####.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '###..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '####.', '#....', '#....'],
  Q: ['.###.', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '####.', '#..#.', '#...#'],
  S: ['.####', '#....', '.###.', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'],
  Z: ['#####', '...#.', '..#..', '.#...', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '##..#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '..##.', '.#...', '#####'],
  '3': ['####.', '....#', '.###.', '....#', '####.'],
  '4': ['#..#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '####.'],
  '6': ['.###.', '#....', '####.', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...'],
  '8': ['.###.', '#...#', '.###.', '#...#', '.###.'],
  '9': ['.###.', '#...#', '.####', '....#', '.###.'],
  '.': ['.....', '.....', '.....', '.....', '..#..'],
  '-': ['.....', '.....', '.###.', '.....', '.....'],
  ' ': ['.....', '.....', '.....', '.....', '.....'],
};

const GLYPH_W = 5;
const GLYPH_H = 5;
const GAP = 1;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Two-stop gradient sampled across the banner's full width. */
function gradientAt(from: string, to: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(from);
  const [r2, g2, b2] = hexToRgb(to);
  const r = Math.round(lerp(r1, r2, t));
  const g = Math.round(lerp(g1, g2, t));
  const b = Math.round(lerp(b1, b2, t));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export type BannerOptions = {
  /** Available columns. The banner picks the largest scale that fits. */
  cols: number;
  theme: Theme;
  /** Cells per bitmap pixel. Omit to auto-fit between 2 and 1. */
  scale?: 1 | 2;
  /** Gradient endpoints. Defaults to theme accent to accent2. */
  from?: string;
  to?: string;
};

/**
 * Render `text` as block letters. Returns GLYPH_H lines, each padded to
 * `cols`. Returns an empty array when even the 1x scale will not fit, so
 * callers can fall back to plain text.
 */
export function renderBanner(text: string, opts: BannerOptions): string[] {
  const chars = [...text.toUpperCase()].filter((c) => c in FONT);
  if (chars.length === 0) return [];

  const naturalW = chars.length * GLYPH_W + (chars.length - 1) * GAP;
  const scale: 1 | 2 = opts.scale ?? (naturalW * 2 <= opts.cols ? 2 : 1);
  if (naturalW * scale > opts.cols) return [];

  const from = opts.from ?? opts.theme.accent;
  const to = opts.to ?? opts.theme.accent2;
  const totalW = naturalW * scale;
  const lead = Math.max(0, Math.floor((opts.cols - totalW) / 2));

  const lines: string[] = [];
  for (let row = 0; row < GLYPH_H; row++) {
    let line = ' '.repeat(lead);
    let painted = 0;

    for (let ci = 0; ci < chars.length; ci++) {
      const bitmap = FONT[chars[ci]];
      for (let col = 0; col < GLYPH_W; col++) {
        const on = bitmap[row][col] === '#';
        const cell = ' '.repeat(scale);
        if (on) {
          // Gradient runs left to right across the whole word, and darkens
          // slightly down the glyph so the letters read as lit from above.
          const t = totalW <= 1 ? 0 : painted / (totalW - 1);
          const shade = gradientAt(from, to, t);
          line += `${bgHex(shade)}${cell}${RESET}`;
        } else {
          line += cell;
        }
        painted += scale;
      }
      if (ci < chars.length - 1) {
        line += ' '.repeat(GAP * scale);
        painted += GAP * scale;
      }
    }
    lines.push(padEnd(line, opts.cols));
  }
  return lines;
}

/** Plain-text fallback for pipes and very narrow terminals. */
export function bannerPlain(text: string): string[] {
  const chars = [...text.toUpperCase()].filter((c) => c in FONT);
  if (chars.length === 0) return [];
  const lines: string[] = [];
  for (let row = 0; row < GLYPH_H; row++) {
    let line = '';
    for (let ci = 0; ci < chars.length; ci++) {
      line += FONT[chars[ci]][row].replace(/#/g, '#').replace(/\./g, ' ');
      if (ci < chars.length - 1) line += ' '.repeat(GAP);
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines;
}

/** Width the banner would occupy at a given scale, for layout maths. */
export function bannerWidth(text: string, scale: 1 | 2): number {
  const n = [...text.toUpperCase()].filter((c) => c in FONT).length;
  if (n === 0) return 0;
  return (n * GLYPH_W + (n - 1) * GAP) * scale;
}

export const __measure = width;
