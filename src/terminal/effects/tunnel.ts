/**
 * Rotating textured tunnel.
 *
 * The trick is that nothing here is 3D. For every cell we take the polar
 * coordinates of its offset from centre and read a texture at (1/radius, angle).
 * Sliding the depth term over time makes the checkerboard rush outward; sliding
 * the angle term rotates it. The reciprocal is what supplies the perspective.
 *
 * Cells are roughly 1:2, so the vertical offset is doubled before the radius is
 * taken, otherwise the tunnel mouth is an ellipse.
 */

import { bgRgb, hexToRgb, RESET } from '../ansi';
import type { Effect, EffectCtx } from '../types';

/**
 * Texture bands along the depth axis, and spokes around it.
 *
 * SPOKES must stay even. The angle runs -PI to +PI, so the spoke index at the
 * wrap is 0 on one side and SPOKES on the other; only an even SPOKES leaves
 * those two with the same checkerboard parity and no seam down the left edge.
 */
const RINGS = 5;
const SPOKES = 14;

/** Texture scroll rates, in bands per second. */
const RUSH = 3.2;
const SPIN = 1.1;

/** Radius floor. The centre is a singularity for 1/r. */
const EPS = 0.02;

const TWO_PI = Math.PI * 2;

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

/** Snap a channel to a 4-wide step so neighbouring cells share a colour. */
const quant = (n: number): number => (n | 0) & 0xfc;

function render(ctx: EffectCtx): string[] {
  const { cols, rows, t, theme } = ctx;
  if (rows <= 0) return [];
  if (cols <= 0) return new Array(rows).fill('');

  const [r1, g1, b1] = hexToRgb(theme.accent);
  const [r2, g2, b2] = hexToRgb(theme.accent3);

  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  // Radius of 1 sits at the left and right edges of the frame.
  const half = Math.max(1, cols / 2);

  const out: string[] = new Array(rows);

  for (let y = 0; y < rows; y++) {
    // One row of vertical travel covers two columns of physical distance.
    const dy = (y - cy) * 2;
    let line = '';
    let cur = -1;

    for (let x = 0; x < cols; x++) {
      const dx = x - cx;
      const r = Math.max(EPS, Math.sqrt(dx * dx + dy * dy) / half);
      const depth = 1 / r;
      const angle = Math.atan2(dy, dx);

      const qd = Math.floor(depth * RINGS + t * RUSH);
      const qa = Math.floor(((angle + Math.PI) / TWO_PI) * SPOKES + t * SPIN);
      const lit = (qd ^ qa) & 1;

      // Far wall (large r) is bright; the throat falls away into the dark.
      const shade = clamp01(clamp01(r * 1.15) * (lit ? 1 : 0.42) + 0.06);
      const k = clamp01(r * 0.9);

      // Quantised to 4 levels per channel-step: invisible on a gradient this
      // smooth, and it gives long runs the emitter below can collapse.
      const rr = quant(lerp(r1, r2, k) * shade);
      const gg = quant(lerp(g1, g2, k) * shade);
      const bb = quant(lerp(b1, b2, k) * shade);
      const packed = (rr << 16) | (gg << 8) | bb;

      if (packed !== cur) {
        line += bgRgb((packed >> 16) & 255, (packed >> 8) & 255, packed & 255);
        cur = packed;
      }
      // Solid fill, always a background-coloured space.
      line += ' ';
    }

    out[y] = line + RESET;
  }

  return out;
}

export const tunnel: Effect = {
  id: 'tunnel',
  label: 'tunnel',
  fps: 30,
  render,
};
