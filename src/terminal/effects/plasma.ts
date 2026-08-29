/**
 * Four-sine plasma, painted with background-coloured spaces.
 *
 * Two deliberate departures from the demoscene default. The y term is halved
 * because a terminal cell is roughly twice as tall as it is wide, and without
 * that correction the blobs come out vertically stretched. And the hue rides
 * between theme.accent and theme.accent2 instead of a full rainbow, so the
 * effect still reads as this site rather than as a generic screensaver.
 */

import { bgRgb, RESET, exact, hexToRgb } from '../ansi';
import type { Effect, EffectCtx } from '../types';

/**
 * Viewport dimensions reach an effect from a browser fit calculation or a
 * Worker query string, so neither integrality nor finiteness is guaranteed.
 * Flooring here is what keeps the returned line count equal to the row count
 * the caller thinks it asked for.
 */
function dim(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/** Hue in degrees, 0..360. Saturation and value are dropped; only hue is used. */
function hueOf(hex: string): number {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hh = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 1) [r, g, b] = [c, x, 0];
  else if (hh < 2) [r, g, b] = [x, c, 0];
  else if (hh < 3) [r, g, b] = [0, c, x];
  else if (hh < 4) [r, g, b] = [0, x, c];
  else if (hh < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [((r + m) * 255) | 0, ((g + m) * 255) | 0, ((b + m) * 255) | 0];
}

function render(ctx: EffectCtx): string[] {
  const { t, theme } = ctx;
  const cols = dim(ctx.cols);
  const rows = dim(ctx.rows);

  const hA = hueOf(theme.accent);
  const hB = hueOf(theme.accent2);
  // Travel the short way around the wheel, so violet to mint sweeps through
  // blue rather than through the whole spectrum.
  let arc = hB - hA;
  if (arc > 180) arc -= 360;
  else if (arc < -180) arc += 360;

  const lines: string[] = [];
  for (let y = 0; y < rows; y++) {
    // Cells are about 1:2, so a step in y covers twice the ground a step in x
    // does. Halving the y term restores round blobs.
    const yy = y * 0.5;
    let out = '';
    let lastR = -1;
    let lastG = -1;
    let lastB = -1;

    for (let x = 0; x < cols; x++) {
      const v =
        Math.sin(x * 0.12 + t * 1.1) +
        Math.sin(yy * 0.22 - t * 0.7) +
        Math.sin((x + yy) * 0.09 + t * 0.5) +
        Math.sin(Math.sqrt(x * x + yy * yy) * 0.16 - t * 0.9);

      // Sum of four unit sines lands in -4..4; fold to 0..1.
      const u = (v + 4) / 8;
      // A little overshoot past each accent keeps the extremes from flattening
      // into a solid band at the turning points.
      const hue = hA + arc * (u * 1.24 - 0.12);
      const sat = 0.62 + 0.28 * Math.sin(v * 0.8 + t * 0.6);
      const val = 0.34 + 0.5 * u;

      const [r, g, b] = hsvToRgb(hue, sat, val);
      if (r !== lastR || g !== lastG || b !== lastB) {
        out += bgRgb(r, g, b);
        lastR = r;
        lastG = g;
        lastB = b;
      }
      out += ' ';
    }
    lines.push(exact(out, cols) + RESET);
  }
  return lines;
}

export const plasma: Effect = {
  id: 'plasma',
  label: 'plasma',
  fps: 30,
  render,
};
