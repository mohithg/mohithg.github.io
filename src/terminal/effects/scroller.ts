/**
 * Demoscene greetz scroller.
 *
 * Bottom band only: copper bars as background-coloured spaces (never block
 * glyphs, so the bars stay seamless in any font), with a sine-rippled message
 * riding on top in a cycling copper gradient.
 */

import type { Effect, EffectCtx } from '../types';
import * as ansi from '../ansi';

const MESSAGE = [
  'GREETZ FROM MOHITH G ... ',
  'YES, THIS IS A REAL TERMINAL, AND YES, YOU ARE REALLY READING A SCROLLER IN A BROWSER TAB. ',
  'RESPECT TO ANYONE WHO STILL TYPES HELP BEFORE THEY TYPE ANYTHING ELSE. ',
  'SHOUTS TO THE 2400 BAUD CREW, TO EVERY SYSOP WHO EVER RAN A ONE LINE BBS, ',
  'AND TO YOU, RIGHT NOW, SQUINTING AT THE BOTTOM OF THE SCREEN. ',
  'ANY KEY DROPS YOU BACK. THEN TYPE LS, AND POKE AROUND. ',
  'FULL STORY LIVES AT MOHITHG.COM ... ',
  'WRAPPING AROUND IN 3 ... 2 ... 1 ... ',
].join('');

/** Dark to hot, sampled by bar intensity. Classic Amiga copperlist ramp. */
const COPPER = ['#140800', '#48200A', '#8C4409', '#D07A14', '#FFC24E', '#FFF0BE'] as const;
/** Text ramp runs hotter so glyphs stay legible over the brightest bar. */
const TEXT = ['#7A3A08', '#D08A1C', '#FFD267', '#FFF6DC', '#FFD267', '#D08A1C'] as const;

function ramp(stops: readonly string[], p: number): [number, number, number] {
  const q = ((p % 1) + 1) % 1;
  const x = q * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = ansi.hexToRgb(stops[i]);
  const b = ansi.hexToRgb(stops[i + 1]);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Columns per second. Fast enough to read, slow enough to feel like 1994. */
const SPEED = 20;

/**
 * Viewports reach effects from a resize observer, so they can arrive fractional
 * or negative for a frame or two, and array lengths reject both.
 */
const dim = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

export const scroller: Effect = {
  id: 'scroller',
  label: 'greetz scroller',
  fps: 30,

  render(ctx: EffectCtx): string[] {
    const { t } = ctx;
    const cols = dim(ctx.cols);
    const rows = dim(ctx.rows);
    if (rows <= 0) return [];
    if (cols <= 0) return new Array(rows).fill('');

    const band = Math.min(rows, 9);
    const top = rows - band;
    const amp = (band - 1) / 2;

    // Where each glyph sits horizontally this frame, wrapping through a gap of
    // one screen width so the message never overlaps its own tail.
    const period = MESSAGE.length + cols;
    const offset = (t * SPEED) % period;

    // Per-row cells for the band. Default is a space that shows the bar behind it.
    const cells: string[][] = [];
    for (let r = 0; r < band; r += 1) cells.push(new Array<string>(cols).fill(' '));

    for (let i = 0; i < MESSAGE.length; i += 1) {
      const x = Math.round(cols - offset + i);
      // Positive form so a non-finite x is rejected rather than indexed with.
      if (!(x >= 0 && x < cols)) continue;
      // Clamped because y indexes the band, and rounding at the sine peaks must
      // never be allowed to land one row past the last one.
      const wave = Math.round(amp * (1 + Math.sin(x * 0.28 + t * 2.6)));
      const y = wave < 0 ? 0 : wave > band - 1 ? band - 1 : wave;
      const [r, g, b] = ramp(TEXT, i * 0.045 - t * 0.6);
      cells[y][x] = ansi.fgRgb(r, g, b) + MESSAGE[i];
    }

    const lines: string[] = new Array(rows);
    for (let r = 0; r < top; r += 1) {
      lines[r] = ansi.bgHex(ctx.theme.bg) + ' '.repeat(cols) + ansi.RESET;
    }
    for (let r = 0; r < band; r += 1) {
      // Second, slower sine: the bar stack drifts up and down under the text.
      const intensity = 0.5 + 0.5 * Math.sin(r * 0.85 - t * 1.15);
      const [br, bg, bb] = ramp(COPPER, intensity * 0.999);
      lines[top + r] = ansi.exact(ansi.bgRgb(br, bg, bb) + cells[r].join(''), cols) + ansi.RESET;
    }
    return lines;
  },
};
