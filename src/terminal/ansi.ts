/**
 * ANSI escape primitives.
 *
 * Two rules that the whole visual design leans on:
 *
 * 1. Solid fills are painted with background-coloured spaces, never with block
 *    glyphs. A background colour fills the entire cell by definition, so fills
 *    are seamless in any font. This is what lets the terminal keep Geist Mono
 *    (already shipped, coherent with the rest of the site) and still get clean
 *    block art. Half-blocks stay available where an effect wants double
 *    vertical resolution and can tolerate a hairline.
 *
 * 2. Every function that measures or pads is ANSI-aware. Escape sequences are
 *    zero-width, so naive .length on a coloured string is always wrong.
 */

export const ESC = '\x1b';
export const CSI = '\x1b[';

export const RESET = `${CSI}0m`;

/* ------------------------------------------------------------------ *
 * Colour
 * ------------------------------------------------------------------ */

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Truecolor foreground from a "#RRGGBB" string. */
export function fgHex(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${CSI}38;2;${r};${g};${b}m`;
}

/** Truecolor background from a "#RRGGBB" string. */
export function bgHex(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${CSI}48;2;${r};${g};${b}m`;
}

export function fgRgb(r: number, g: number, b: number): string {
  return `${CSI}38;2;${r | 0};${g | 0};${b | 0}m`;
}

export function bgRgb(r: number, g: number, b: number): string {
  return `${CSI}48;2;${r | 0};${g | 0};${b | 0}m`;
}

export const fg256 = (n: number): string => `${CSI}38;5;${n | 0}m`;
export const bg256 = (n: number): string => `${CSI}48;5;${n | 0}m`;

/* ------------------------------------------------------------------ *
 * Attributes
 * ------------------------------------------------------------------ */

export const bold = (s: string): string => `${CSI}1m${s}${CSI}22m`;
export const dim = (s: string): string => `${CSI}2m${s}${CSI}22m`;
export const italic = (s: string): string => `${CSI}3m${s}${CSI}23m`;
export const underline = (s: string): string => `${CSI}4m${s}${CSI}24m`;
export const inverse = (s: string): string => `${CSI}7m${s}${CSI}27m`;

/** Wrap `s` in a truecolor foreground, restoring the default afterwards. */
export const paint = (hex: string, s: string): string => `${fgHex(hex)}${s}${CSI}39m`;

/** Wrap `s` in a truecolor background, restoring the default afterwards. */
export const fill = (hex: string, s: string): string => `${bgHex(hex)}${s}${CSI}49m`;

/* ------------------------------------------------------------------ *
 * Cursor and screen
 * ------------------------------------------------------------------ */

/** 1-based, like the real escape sequence. */
export const moveTo = (row: number, col: number): string => `${CSI}${row};${col}H`;
export const HOME = `${CSI}H`;
export const CLEAR = `${CSI}2J${CSI}H`;
export const CLEAR_SCROLLBACK = `${CSI}3J`;
export const CLEAR_LINE = `${CSI}2K`;
export const CLEAR_TO_EOL = `${CSI}K`;
export const HIDE_CURSOR = `${CSI}?25l`;
export const SHOW_CURSOR = `${CSI}?25h`;
export const ALT_SCREEN_ON = `${CSI}?1049h`;
export const ALT_SCREEN_OFF = `${CSI}?1049l`;

/* ------------------------------------------------------------------ *
 * Measuring
 * ------------------------------------------------------------------ */

// Matches SGR and the handful of other CSI sequences we ever emit.
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, '');
}

/** True for codepoints that occupy two terminal cells. */
function isWide(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

/** Visible width in terminal cells, ignoring escape sequences. */
export function width(s: string): number {
  let w = 0;
  for (const ch of stripAnsi(s)) {
    const cp = ch.codePointAt(0) ?? 0;
    // Combining marks add nothing.
    if (cp >= 0x0300 && cp <= 0x036f) continue;
    w += isWide(cp) ? 2 : 1;
  }
  return w;
}

/* ------------------------------------------------------------------ *
 * Fitting
 * ------------------------------------------------------------------ */

/**
 * Cut to `max` visible columns, preserving escape sequences that appear before
 * the cut so colour never leaks past the boundary.
 */
export function truncate(s: string, max: number, ellipsis = '…'): string {
  if (max <= 0) return '';
  if (width(s) <= max) return s;

  const limit = max - width(ellipsis);
  let out = '';
  let w = 0;
  let i = 0;

  while (i < s.length) {
    if (s[i] === '\x1b') {
      const m = /^\x1b\[[0-9;?]*[A-Za-z]/.exec(s.slice(i));
      if (m) {
        out += m[0];
        i += m[0].length;
        continue;
      }
    }
    const ch = String.fromCodePoint(s.codePointAt(i) as number);
    const cw = isWide(ch.codePointAt(0) as number) ? 2 : 1;
    if (w + cw > limit) break;
    out += ch;
    w += cw;
    i += ch.length;
  }
  return `${out}${ellipsis}`;
}

export function padEnd(s: string, w: number, ch = ' '): string {
  const pad = w - width(s);
  return pad > 0 ? s + ch.repeat(pad) : s;
}

export function padStart(s: string, w: number, ch = ' '): string {
  const pad = w - width(s);
  return pad > 0 ? ch.repeat(pad) + s : s;
}

export function center(s: string, w: number, ch = ' '): string {
  const pad = w - width(s);
  if (pad <= 0) return s;
  const left = Math.floor(pad / 2);
  return ch.repeat(left) + s + ch.repeat(pad - left);
}

/** Pad or truncate to exactly `w` visible columns. */
export function exact(s: string, w: number): string {
  const cur = width(s);
  if (cur === w) return s;
  return cur > w ? padEnd(truncate(s, w), w) : padEnd(s, w);
}

/**
 * Greedy word wrap on plain text. Blocks are wrapped before colour is applied,
 * which keeps this simple and correct.
 */
export function wrap(text: string, w: number): string[] {
  if (w <= 0) return [text];
  const out: string[] = [];

  for (const paragraph of text.split('\n')) {
    if (paragraph === '') {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line === '') {
        line = word;
      } else if (width(line) + 1 + width(word) <= w) {
        line += ` ${word}`;
      } else {
        out.push(line);
        line = word;
      }
      // A single word longer than the column: hard-split it.
      while (width(line) > w) {
        out.push(truncate(line, w, ''));
        line = line.slice(truncate(line, w, '').length);
      }
    }
    if (line !== '') out.push(line);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Box drawing
 * ------------------------------------------------------------------ */

export const BOX = {
  tl: '┌',
  tr: '┐',
  bl: '└',
  br: '┘',
  h: '─',
  v: '│',
  teeL: '├',
  teeR: '┤',
  teeT: '┬',
  teeB: '┴',
  cross: '┼',
} as const;

export const BOX_ROUND = { ...BOX, tl: '╭', tr: '╮', bl: '╰', br: '╯' } as const;

/** Half blocks, for effects that want double vertical resolution. */
export const HALF = { upper: '▀', lower: '▄', full: '█' } as const;

/** Shade ramp, darkest to lightest. Used by fire and plasma fallbacks. */
export const SHADE = [' ', '░', '▒', '▓', '█'] as const;

/* ------------------------------------------------------------------ *
 * Deterministic RNG
 * ------------------------------------------------------------------ */

/** mulberry32. Seeded so every effect frame is reproducible in tests. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
