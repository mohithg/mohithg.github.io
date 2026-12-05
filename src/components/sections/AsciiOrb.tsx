import { useEffect, useRef } from 'react';

// A slowly turning torus drawn in characters: a clean shaded ring cut into
// segments whose seams travel around it, many moving as one. Plain math, no 3D
// library. The server renders a real still frame; the island animates it at
// most ~30fps, only while it is on screen and the tab is visible, and never
// under reduced motion.

export const COLS = 100;
export const ROWS = 46;
/** The box is this tall for its width; the CSS uses the same ratio. */
const BOX = 0.8;
/** A character cell's width over its height, for a 0.6em mono advance. */
const ASPECT = 0.6 / ((COLS * 0.6 * BOX) / ROWS);
/** Twelve steps of shading, dark to light. */
const RAMP = ' .,-~:;=!*#$@';
/** Ramp index where each colour tier starts: dim paper, violet, mint. */
const TIER_MID = 6;
const TIER_HIGH = 11;

const SEG_PHI = 420;
const SEG_TH = 150;
const COS_PHI = new Float64Array(SEG_PHI);
const SIN_PHI = new Float64Array(SEG_PHI);
const COS_TH = new Float64Array(SEG_TH);
const SIN_TH = new Float64Array(SEG_TH);
for (let i = 0; i < SEG_PHI; i++) {
  COS_PHI[i] = Math.cos((i / SEG_PHI) * Math.PI * 2);
  SIN_PHI[i] = Math.sin((i / SEG_PHI) * Math.PI * 2);
}
for (let j = 0; j < SEG_TH; j++) {
  COS_TH[j] = Math.cos((j / SEG_TH) * Math.PI * 2);
  SIN_TH[j] = Math.sin((j / SEG_TH) * Math.PI * 2);
}

const R = 1;
const r = 0.42;
const K2 = 5;
/** Fit the ring's width to the grid, with a small margin. */
const K1 = ((COLS * 0.5 * ASPECT * (K2 - 0.6)) / (R + r)) * 0.95;
const L = [-0.45, 0.62, -0.64] as const;
/** Blinn half-vector between the light and the viewer (who looks along +z). */
const H = (() => {
  const h = [L[0], L[1], L[2] - 1];
  const n = Math.hypot(h[0], h[1], h[2]);
  return [h[0] / n, h[1] / n, h[2] / n] as const;
})();
/** Rows to raise the ring by: perspective makes its near side larger. */
const LIFT = 2.5;
const zbuf = new Float32Array(COLS * ROWS);
const lum = new Float32Array(COLS * ROWS);
/** Segments around the ring; their seams travel along it. */
const SEGMENTS = 14;

/** One frame at time `t` (seconds): three strings, one per colour tier. */
export function frame(t: number): [string, string, string] {
  zbuf.fill(0);
  // Tilt and wobble keep the hole in view; the seams' travel carries the motion.
  const A = 0.68 + 0.12 * Math.sin(t * 0.21);
  const B = 0.45 * Math.sin(t * 0.15);
  const cA = Math.cos(A);
  const sA = Math.sin(A);
  const cB = Math.cos(B);
  const sB = Math.sin(B);
  const travel = t * 0.35;
  for (let i = 0; i < SEG_PHI; i++) {
    const cp = COS_PHI[i];
    const sp = SIN_PHI[i];
    const seam = Math.cos(SEGMENTS * ((i / SEG_PHI) * Math.PI * 2 - travel)) > 0.88 ? 0.45 : 1;
    for (let j = 0; j < SEG_TH; j++) {
      const ct = COS_TH[j];
      const st = SIN_TH[j];
      const rr = R + r * ct;
      // A point on the ring and its normal, tilted about x, then turned about y.
      const x0 = rr * cp;
      const y0 = rr * sp;
      const z0 = r * st;
      const y1 = y0 * cA - z0 * sA;
      const z1 = y0 * sA + z0 * cA;
      const x = x0 * cB + z1 * sB;
      const z = -x0 * sB + z1 * cB;
      const ooz = 1 / (z + K2);
      const col = Math.round(COLS / 2 + (K1 * ooz * x) / ASPECT);
      const row = Math.round(ROWS / 2 - LIFT - K1 * ooz * y1);
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) continue;
      const k = row * COLS + col;
      if (ooz <= zbuf[k]) continue;
      zbuf[k] = ooz;
      const nx0 = ct * cp;
      const ny0 = ct * sp;
      const ny = ny0 * cA - st * sA;
      const nz1 = ny0 * sA + st * cA;
      const nx = nx0 * cB + nz1 * sB;
      const nz = -nx0 * sB + nz1 * cB;
      const diffuse = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      const spec = Math.max(0, nx * H[0] + ny * H[1] + nz * H[2]) ** 24;
      lum[k] = Math.min(1, seam * (0.05 + 0.8 * diffuse ** 1.3 + 0.5 * spec));
    }
  }
  let dim = '';
  let mid = '';
  let high = '';
  const top = RAMP.length - 1;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const k = row * COLS + col;
      const idx = zbuf[k] ? Math.max(1, Math.round(lum[k] * top)) : 0;
      const ch = RAMP[idx];
      dim += idx > 0 && idx < TIER_MID ? ch : ' ';
      mid += idx >= TIER_MID && idx < TIER_HIGH ? ch : ' ';
      high += idx >= TIER_HIGH ? ch : ' ';
    }
    if (row < ROWS - 1) {
      dim += '\n';
      mid += '\n';
      high += '\n';
    }
  }
  return [dim, mid, high];
}

/** The still frame: the server's, and the one reduced motion keeps. */
const T0 = 2.4;
const STILL = frame(T0);
const FRAME_MS = 1000 / 30;

export default function AsciiOrb() {
  const host = useRef<HTMLDivElement>(null);
  const layers = useRef<(HTMLPreElement | null)[]>([]);

  useEffect(() => {
    const el = host.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let visible = false;
    let last = 0;
    let t = T0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (last && now - last < FRAME_MS - 2) return;
      t += last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const f = frame(t);
      for (let q = 0; q < 3; q++) {
        const pre = layers.current[q];
        if (pre) pre.textContent = f[q];
      }
    };
    const start = () => {
      if (raf || !visible || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(el);
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div ref={host} className="ascii-orb" aria-hidden="true">
      {STILL.map((text, q) => (
        <pre
          key={q}
          className={`ascii-orb-layer ascii-orb-${q}`}
          ref={(node) => {
            layers.current[q] = node;
          }}
        >
          {text}
        </pre>
      ))}
    </div>
  );
}
