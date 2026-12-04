// Pure layout and timing maths for the level system. No pixi.js, no DOM.
// The WebGL scene (level-scene.ts) and the static SVG poster both draw from
// this module, so the canvas lines up with the poster it fades in over.
import { DIMENSIONS, LEVELS, type DimensionId } from '../../lib/ai-native/model';

export type LevelVariant = 'hero' | 'strip' | 'result';
export type LevelDims = Record<DimensionId, number>;

export const VARIANTS = ['hero', 'strip', 'result'] as const satisfies readonly LevelVariant[];
export const PARTICLE_CAPS: Record<LevelVariant, number> = { strip: 300, hero: 1500, result: 800 };

export const COLORS = {
  mint: '#00E5A0',
  violet: '#7C5CFF',
  violetSoft: '#A088FF',
  pink: '#FF5C8A',
  paper: '#F5F5F0',
} as const;

// ── Level state ─────────────────────────────────────────────────────────────

export interface LevelState {
  /** 0..1, the knowledge lattice (L1 to L2). */
  lattice: number;
  /** 0..1, gates on the paths (L2 to L3). */
  gates: number;
  /** 1..12, parallel lanes (L3 to L4). */
  lanes: number;
  /** 0..1, the six outer satellites (L4 to L5). */
  satellites: number;
}

export const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);
export const smooth = (x: number): number => x * x * (3 - 2 * x);
export const easeOutBack = (x: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const easeInOutCubic = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export function clampProgress(progress: number): number {
  return Number.isFinite(progress) ? Math.min(5, Math.max(0, progress)) : 0;
}

export function levelState(progress: number): LevelState {
  const p = clampProgress(progress);
  return {
    lattice: clamp01(p - 1),
    gates: clamp01(p - 2),
    lanes: 1 + 11 * clamp01(p - 3),
    satellites: clamp01(p - 4),
  };
}

// ── Loop timing (home strip) ────────────────────────────────────────────────

export const LOOP_SECONDS = 20;
const LOOP_HOLD = 0.7; // seconds held at each level before easing to the next

/** 0 → 5 → 0 over LOOP_SECONDS, holding at every level. */
export function loopProgress(seconds: number): number {
  const seg = LOOP_SECONDS / 10;
  const t = ((seconds % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const i = Math.min(9, Math.floor(t / seg));
  const f = t - i * seg;
  const e = f <= LOOP_HOLD ? 0 : easeInOutCubic(clamp01((f - LOOP_HOLD) / (seg - LOOP_HOLD)));
  return i < 5 ? i + e : 10 - i - e;
}

/** Loop clock, in seconds, at which the loop sits on the level nearest `progress`, going up. */
export function loopSeed(progress: number): number {
  return (LOOP_SECONDS / 10) * Math.round(clampProgress(progress));
}

// ── Geometry ────────────────────────────────────────────────────────────────
// Everything lives on a triangular lattice with unit spacing around the core,
// seen as a tilted disc: x is scaled by sx, y by sy.

interface Frame {
  width: number;
  height: number;
  sx: number;
  sy: number;
  /** Scale of every glow and stroke relative to the hero. */
  glow: number;
}

const FRAMES: Record<LevelVariant, Frame> = {
  hero: { width: 1200, height: 720, sx: 152, sy: 92, glow: 1 },
  strip: { width: 1200, height: 400, sx: 166, sy: 48, glow: 0.62 },
  result: { width: 900, height: 660, sx: 112, sy: 86, glow: 0.86 },
};

export const SAT_RADIUS = 3.15;
const DEPTH = 0.12; // front of the disc is drawn this much larger than the middle
export const GATE_DISTANCE = 1.5; // along every route, in lattice units

export interface GeoNode { x: number; y: number; ring: 0 | 1 | 2; t0: number }
export interface GeoEdge { a: number; b: number; t0: number }
export interface GeoRoute {
  /** Flat [x0, y0, x1, y1, ...] polyline in lattice units, core to satellite. */
  pts: number[];
  /** Cumulative distance at each point. */
  cum: number[];
  /** Length of the part inside the lattice (core to rim node). */
  baseLen: number;
  fullLen: number;
  sat: number;
  /** Order in which lanes come alive as `lanes` goes 1 to 12. */
  rank: number;
}
export interface GeoGate { route: number; x: number; y: number; dirX: number; dirY: number; t0: number }
export interface GeoSat { x: number; y: number; dim: DimensionId; t0: number; tint: 'mint' | 'violet' | 'pink' }

export interface Geometry extends Frame {
  variant: LevelVariant;
  cx: number;
  cy: number;
  nodes: GeoNode[];
  edges: GeoEdge[];
  routes: GeoRoute[];
  gates: GeoGate[];
  satellites: GeoSat[];
  /** Lattice point to frame pixels: [x, y, depthScale]. `rot` spins the disc. */
  project(x: number, y: number, rot?: number): [number, number, number];
}

// Lane ignition order: opposite sides first, then the gaps.
const LANE_ORDER = [10, 4, 0, 6, 2, 8, 11, 5, 1, 7, 3, 9];
const SAT_TINTS = ['mint', 'violet', 'pink', 'mint', 'violet', 'pink'] as const;
const NODE_DUR = 0.22;
const GATE_DUR = 0.3;
const REACH_DUR = 0.5;

const geometryCache = new Map<LevelVariant, Geometry>();

export function sceneGeometry(variant: LevelVariant): Geometry {
  const cached = geometryCache.get(variant);
  if (cached) return cached;
  const frame = FRAMES[variant];
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const polar = (r: number, deg: number): [number, number] => [r * Math.cos(rad(deg)), r * Math.sin(rad(deg))];

  // 0 core · 1..6 inner ring · 7..12 rim corners · 13..18 rim mids
  const nodes: GeoNode[] = [{ x: 0, y: 0, ring: 0, t0: 0 }];
  for (let k = 0; k < 6; k++) {
    const [x, y] = polar(1, k * 60);
    nodes.push({ x, y, ring: 1, t0: 0.02 + 0.045 * k });
  }
  for (let k = 0; k < 6; k++) {
    const [x, y] = polar(2, k * 60);
    nodes.push({ x, y, ring: 2, t0: 0.38 + 0.03 * k });
  }
  for (let k = 0; k < 6; k++) {
    const [x, y] = polar(Math.sqrt(3), k * 60 + 30);
    nodes.push({ x, y, ring: 2, t0: 0.5 + 0.03 * k });
  }

  const edges: GeoEdge[] = [];
  for (let a = 0; a < nodes.length; a++) {
    for (let b = a + 1; b < nodes.length; b++) {
      const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
      if (Math.abs(d - 1) < 1e-6) edges.push({ a, b, t0: Math.max(nodes[a].t0, nodes[b].t0) - 0.05 });
    }
  }

  const satellites: GeoSat[] = DIMENSIONS.map((dim, k) => {
    const [x, y] = polar(SAT_RADIUS, k * 60);
    return { x, y, dim: dim.id, t0: 0.03 + 0.08 * ((k + 1) % 6), tint: SAT_TINTS[k] };
  });

  const routes: GeoRoute[] = [];
  for (let j = 0; j < 12; j++) {
    const k = j >> 1;
    const inner = nodes[1 + k];
    const pts = [0, 0, inner.x, inner.y];
    let sat: number;
    if (j % 2 === 0) {
      const rim = nodes[7 + k];
      sat = k;
      pts.push(rim.x, rim.y, satellites[sat].x, satellites[sat].y);
    } else {
      // Rim mids sit between two satellites; curve on to the next one round,
      // which gives the whole system a slight pinwheel.
      const rim = nodes[13 + k];
      sat = (k + 1) % 6;
      pts.push(rim.x, rim.y);
      const [qx, qy] = polar(2.6, k * 60 + 47);
      const end = satellites[sat];
      for (let s = 1; s <= 12; s++) {
        const t = s / 12;
        const u = 1 - t;
        pts.push(u * u * rim.x + 2 * u * t * qx + t * t * end.x, u * u * rim.y + 2 * u * t * qy + t * t * end.y);
      }
    }
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) {
      cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
    }
    routes.push({ pts, cum, baseLen: cum[2], fullLen: cum[cum.length - 1], sat, rank: LANE_ORDER.indexOf(j) });
  }

  const gates: GeoGate[] = routes.map((r, j) => {
    const out: [number, number] = [0, 0];
    routePoint(r, GATE_DISTANCE, out);
    const dx = r.pts[4] - r.pts[2];
    const dy = r.pts[5] - r.pts[3];
    const len = Math.hypot(dx, dy) || 1;
    return { route: j, x: out[0], y: out[1], dirX: dx / len, dirY: dy / len, t0: 0.04 + 0.05 * r.rank };
  });

  const cx = frame.width / 2;
  const cy = frame.height / 2;
  const geo: Geometry = {
    ...frame,
    variant,
    cx,
    cy,
    nodes,
    edges,
    routes,
    gates,
    satellites,
    project(x, y, rot = 0) {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const rx = x * c - y * s;
      const ry = x * s + y * c;
      return [cx + rx * frame.sx, cy + ry * frame.sy, depthScale(ry)];
    },
  };
  geometryCache.set(variant, geo);
  return geo;
}

/** Size multiplier for something at lattice depth `ry` (after rotation). */
export function depthScale(ry: number): number {
  return 1 + (DEPTH * ry) / SAT_RADIUS;
}

/** Point at distance `d` along a route, written into `out` as lattice x, y. */
export function routePoint(route: GeoRoute, d: number, out: [number, number]): void {
  const { pts, cum } = route;
  const last = cum.length - 1;
  if (d <= 0) {
    out[0] = pts[0];
    out[1] = pts[1];
    return;
  }
  if (d >= cum[last]) {
    out[0] = pts[last * 2];
    out[1] = pts[last * 2 + 1];
    return;
  }
  let i = 1;
  while (cum[i] < d) i++;
  const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1]);
  out[0] = pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * t;
  out[1] = pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * t;
}

// ── Particles: one cycle along a spoke ──────────────────────────────────────

/** Fraction of a cycle at which a particle reaches its marker, and when it moves on. */
export const GATE_ARRIVE = 0.34;
export const GATE_RELEASE = 0.5;
export const AGENT_PERIOD = 5.6; // seconds per cycle

/** Distance along a lane of length `len` at cycle fraction `u`: run in, pause at the marker, run out. */
export function agentDistance(u: number, len: number): number {
  if (u < GATE_ARRIVE) {
    const x = 1 - u / GATE_ARRIVE;
    return GATE_DISTANCE * (1 - x * x);
  }
  if (u < GATE_RELEASE) return GATE_DISTANCE;
  return GATE_DISTANCE + (len - GATE_DISTANCE) * smooth((u - GATE_RELEASE) / (1 - GATE_RELEASE));
}

/** Cycle fraction of agent `m` of `n` on lane `j` at `seconds`. */
export function agentPhase(seconds: number, j: number, m: number, n: number): number {
  const u = seconds / AGENT_PERIOD + m / n + j * 0.6180339887;
  return u - Math.floor(u);
}

// ── Per-element parameters for a given progress ─────────────────────────────

export interface SceneParams {
  progress: number;
  state: LevelState;
  /** The blinking caret of L0, gone once the lattice forms. */
  caret: number;
  /** L1: a second point beside the cursor, with a shuttle between the two. */
  chat: number;
  /** Appearance of each node, 0..1. nodes[0] is the core growing into an orb. */
  nodes: number[];
  /** How far each edge has drawn in, 0..1. */
  edges: number[];
  /** How far each gate has closed, 0..1. */
  gates: number[];
  /** Whether agents travel at all, 0..1. */
  flow: number;
  /** Weight of each lane, 0..1. */
  lanes: number[];
  /** How far each satellite's feeder path has reached out, 0..1. */
  reach: number[];
  /** Presence of each satellite body, 0..1. */
  sats: number[];
  /** Brightness and size of each satellite: dims / 5, or 1 without dims. */
  strength: number[];
}

const appear = (v: number, t0: number, dur: number): number => smooth(clamp01((v - t0) / dur));

export function sceneParams(progress: number, dims: LevelDims | null | undefined, out?: SceneParams): SceneParams {
  const geo = sceneGeometry('hero'); // topology and timings are the same for every variant
  const p = clampProgress(progress);
  const state = levelState(p);
  const o: SceneParams = out ?? {
    progress: 0, state, caret: 0, chat: 0, nodes: [], edges: [], gates: [], flow: 0, lanes: [], reach: [], sats: [], strength: [],
  };
  o.progress = p;
  o.state = state;
  o.caret = 1 - smooth(clamp01(state.lattice / 0.35));
  o.chat = smooth(clamp01(p / 0.8));
  o.nodes[0] = smooth(clamp01(state.lattice / 0.3));
  for (let i = 1; i < geo.nodes.length; i++) o.nodes[i] = appear(state.lattice, geo.nodes[i].t0, NODE_DUR);
  for (let i = 0; i < geo.edges.length; i++) o.edges[i] = appear(state.lattice, geo.edges[i].t0, NODE_DUR);
  for (let j = 0; j < geo.gates.length; j++) o.gates[j] = appear(state.gates, geo.gates[j].t0, GATE_DUR);
  o.flow = smooth(clamp01((state.gates - 0.1) / 0.7));
  for (let j = 0; j < geo.routes.length; j++) o.lanes[j] = smooth(clamp01(state.lanes - geo.routes[j].rank));
  for (let k = 0; k < geo.satellites.length; k++) {
    const reach = appear(state.satellites, geo.satellites[k].t0, REACH_DUR);
    o.reach[k] = reach;
    o.sats[k] = dims ? 1 : smooth(clamp01((reach - 0.6) / 0.4));
    const score = dims ? dims[geo.satellites[k].dim] : 5;
    o.strength[k] = Number.isFinite(score) ? clamp01(score / 5) : 0;
  }
  return o;
}

/**
 * Camera zoom about the centre. Close on the lone cursor, pulling back as the
 * lattice forms and again as the satellites light. With dims the satellites
 * always show, so the camera stays wide.
 */
export function levelZoom(progress: number, hasDims: boolean): number {
  if (hasDims) return 1;
  const p = clampProgress(progress);
  return 1 + 0.38 * (1 - smooth(clamp01((p - 4) / 0.6))) + 0.5 * (1 - smooth(clamp01(p - 1)));
}

/** Faint guide ellipses on the disc: [radius in lattice units, opacity]. */
export const ORBITS: readonly (readonly [number, number])[] = [[1, 0.05], [2, 0.045], [SAT_RADIUS, 0.06]];

// ── Particle budget ─────────────────────────────────────────────────────────

export interface Density {
  dust: number;
  agentsPerLane: number;
  trail: number;
  orbiters: number;
  /** One travelling shimmer on every Nth lattice edge. */
  shimmerEvery: number;
  /** Lights circling the outer ring once the satellites are lit. */
  runners: number;
  sparks: number;
}

export const DENSITY: Record<LevelVariant, Density> = {
  hero: { dust: 230, agentsPerLane: 5, trail: 8, orbiters: 34, shimmerEvery: 2, runners: 18, sparks: 240 },
  result: { dust: 110, agentsPerLane: 3, trail: 6, orbiters: 18, shimmerEvery: 2, runners: 12, sparks: 110 },
  strip: { dust: 44, agentsPerLane: 2, trail: 2, orbiters: 5, shimmerEvery: 7, runners: 4, sparks: 30 },
};

/** Worst-case particle count by part. The scene allocates exactly this many. */
export function particleBudget(variant: LevelVariant): Record<string, number> {
  const d = DENSITY[variant];
  return {
    dust: d.dust,
    core: 12, // four haze clouds, four core layers, the chat shuttle and its trail
    lattice: 18 * 2 + Math.ceil(42 / d.shimmerEvery),
    gates: 12,
    agents: 12 * d.agentsPerLane * (d.trail + 2) + 12, // head, hot centre, trail; one ignition head per lane
    satellites: 6 * (3 + d.orbiters) + d.runners,
    sparks: d.sparks,
  };
}

export interface Dust { x: number; y: number; size: number; alpha: number; tint: 0 | 1 | 2; phase: number; speed: number }

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic background dust, denser toward the disc. Frame pixels. */
export function dustField(variant: LevelVariant, count = DENSITY[variant].dust): Dust[] {
  const f = FRAMES[variant];
  const rnd = mulberry32(0xa11ce + variant.length);
  const out: Dust[] = [];
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.pow(rnd(), 0.7);
    const x = f.width / 2 + Math.cos(a) * r * f.width * 0.52;
    const y = f.height / 2 + Math.sin(a) * r * f.height * 0.5;
    const t = rnd();
    out.push({
      x,
      y,
      size: (2.5 + rnd() * rnd() * 9) * f.glow,
      alpha: 0.2 + rnd() * 0.5,
      tint: t < 0.45 ? 1 : t < 0.8 ? 0 : 2,
      phase: rnd() * Math.PI * 2,
      speed: 0.15 + rnd() * 0.5,
    });
  }
  return out;
}

// ── Labels and overlays ─────────────────────────────────────────────────────

export function levelLabel(progress: number): string {
  const level = LEVELS[Math.round(clampProgress(progress))];
  return `The AI-native level system at L${level.id}, ${level.name}: ${level.line}`;
}

/**
 * Where each satellite sits, as percentages of the frame, for HTML labels laid
 * over the canvas. True when the camera is wide: at L5, or whenever dims are given.
 */
export function satelliteAnchors(variant: LevelVariant): { dim: DimensionId; left: number; top: number }[] {
  const geo = sceneGeometry(variant);
  return geo.satellites.map((s) => {
    const [x, y] = geo.project(s.x, s.y);
    return { dim: s.dim, left: (x / geo.width) * 100, top: (y / geo.height) * 100 };
  });
}

export function frameSize(variant: LevelVariant): { width: number; height: number } {
  const { width, height } = FRAMES[variant];
  return { width, height };
}

// ── Static poster ───────────────────────────────────────────────────────────
// First paint, the reduced-motion view and the no-GPU fallback. Same geometry,
// same parameters, frozen at POSTER_TIME.

export const POSTER_TIME = 1.7;

export interface PosterOptions {
  progress: number;
  variant: LevelVariant;
  dims?: LevelDims | null;
  /**
   * Suffix for the gradient ids, unique per poster on a page. Defaults to a
   * running counter; React passes a useId value so server and client agree.
   */
  uid?: string;
}

let posterSeq = 0;

const n1 = (v: number): string => (Math.round(v * 10) / 10).toString();
const n2 = (v: number): string => (Math.round(v * 100) / 100).toString();

export function posterSvg({ progress, variant, dims = null, uid }: PosterOptions): string {
  const id = `lp-${(uid ?? `n${++posterSeq}`).replace(/[^A-Za-z0-9_-]/g, '')}`;
  const geo = sceneGeometry(variant);
  const P = sceneParams(progress, dims);
  const den = DENSITY[variant];
  const gl = geo.glow;
  const { width: W, height: H, cx, cy } = geo;
  const zoom = levelZoom(P.progress, !!dims);
  const back: string[] = [];
  const fg: string[] = [];
  const pt: [number, number] = [0, 0];

  const glow = (x: number, y: number, r: number, color: 'mint' | 'violet' | 'pink' | 'white', opacity: number, to = fg) => {
    if (opacity < 0.012 || r < 0.3) return;
    to.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="url(#${id}-${color})" opacity="${n2(Math.min(1, opacity))}"/>`);
  };
  const dot = (x: number, y: number, r: number, fill: string, opacity: number) => {
    if (opacity < 0.012) return;
    fg.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${fill}" opacity="${n2(Math.min(1, opacity))}"/>`);
  };

  // Backdrop: stays under the live canvas too.
  back.push(`<ellipse cx="${cx}" cy="${cy}" rx="${n1(W * 0.5)}" ry="${n1(H * 0.52)}" fill="url(#${id}-field)"/>`);
  back.push(`<ellipse cx="${cx}" cy="${cy}" rx="${n1(geo.sx * 2.1)}" ry="${n1(geo.sy * 2.3)}" fill="url(#${id}-well)"/>`);
  for (const [r, o] of ORBITS) {
    fg.push(`<ellipse cx="${cx}" cy="${cy}" rx="${n1(r * geo.sx)}" ry="${n1(r * geo.sy)}" fill="none" stroke="${COLORS.paper}" stroke-opacity="${o}" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
  }

  // The outer ring lights up with the satellites
  const ringGlow = (P.sats.reduce((a, v, i) => a + v * P.strength[i], 0) / 6) * P.state.satellites;
  if (ringGlow > 0.02) {
    fg.push(`<ellipse cx="${cx}" cy="${cy}" rx="${n1(SAT_RADIUS * geo.sx)}" ry="${n1(SAT_RADIUS * geo.sy)}" fill="none" stroke="${COLORS.violetSoft}" stroke-opacity="${n2(0.3 * ringGlow)}" stroke-width="1"/>`);
  }

  // Dust
  const dustGain = 0.55 + 0.45 * (P.progress / 5);
  const tints = ['mint', 'violet', 'pink'] as const;
  for (const d of dustField(variant, Math.min(den.dust, 90))) {
    glow(d.x, d.y, d.size * 0.9, tints[d.tint], d.alpha * dustGain * 0.9);
  }

  // Lattice edges
  for (let i = 0; i < geo.edges.length; i++) {
    const e = geo.edges[i];
    const g = i === 0 ? Math.max(P.edges[i], P.chat) : P.edges[i];
    if (g < 0.02) continue;
    const a = geo.nodes[e.a];
    const b = geo.nodes[e.b];
    const [ax, ay] = geo.project(a.x, a.y);
    const [bx, by] = geo.project(a.x + (b.x - a.x) * g, a.y + (b.y - a.y) * g);
    const chatOnly = i === 0 && P.edges[i] < 0.5;
    fg.push(
      `<line x1="${n1(ax)}" y1="${n1(ay)}" x2="${n1(bx)}" y2="${n1(by)}" stroke="${COLORS.violetSoft}" stroke-opacity="${n2(0.42 * g)}" stroke-width="${n1(Math.max(0.8, 1.1 * gl))}"${chatOnly ? ' stroke-dasharray="3 5"' : ''}/>`,
    );
  }

  // Lanes
  for (let j = 0; j < geo.routes.length; j++) {
    const r = geo.routes[j];
    const w = P.lanes[j] * P.flow;
    if (w < 0.02) continue;
    const len = r.baseLen + (r.fullLen - r.baseLen) * P.reach[r.sat];
    const d: string[] = [];
    for (let i = 0; i < r.cum.length; i++) {
      const stop = r.cum[i] >= len;
      routePoint(r, stop ? len : r.cum[i], pt);
      const [x, y] = geo.project(pt[0], pt[1]);
      d.push(`${i === 0 ? 'M' : 'L'}${n1(x)} ${n1(y)}`);
      if (stop) break;
    }
    fg.push(`<path d="${d.join('')}" fill="none" stroke="${COLORS.mint}" stroke-opacity="${n2(0.38 * w)}" stroke-width="${n1(Math.max(1, 1.6 * gl))}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // Nodes
  for (let i = 1; i < geo.nodes.length; i++) {
    const a = i === 1 ? Math.max(P.nodes[i], P.chat) : P.nodes[i];
    if (a < 0.02) continue;
    const [x, y, k] = geo.project(geo.nodes[i].x, geo.nodes[i].y);
    const big = i === 1 ? 1 + 0.5 * P.chat * (1 - P.state.lattice) : 1;
    glow(x, y, 24 * gl * k * a * big, 'violet', 0.75 * a);
    dot(x, y, 2.4 * gl * k * big, '#E8E0FF', 0.95 * a);
  }

  // Agents, frozen mid-flight
  for (let j = 0; j < geo.routes.length; j++) {
    const r = geo.routes[j];
    const w = P.lanes[j] * P.flow;
    if (w < 0.02) continue;
    const len = r.baseLen + (r.fullLen - r.baseLen) * P.reach[r.sat];
    const trail = Math.min(den.trail, 5);
    for (let m = 0; m < den.agentsPerLane; m++) {
      const u = agentPhase(POSTER_TIME, j, m, den.agentsPerLane);
      for (let t = trail; t >= 0; t--) {
        const ut = u - t * 0.012;
        if (ut < 0) continue;
        routePoint(r, agentDistance(ut, len), pt);
        const [x, y, k] = geo.project(pt[0], pt[1]);
        const env = smooth(Math.min(1, ut / 0.06)) * smooth(Math.min(1, (1 - ut) / 0.08));
        const f = 1 - t / (trail + 1);
        if (t === 0) {
          glow(x, y, 11 * gl * k, 'mint', w * env);
          dot(x, y, 1.9 * gl * k, '#FFFFFF', w * env);
        } else {
          glow(x, y, (3 + 5 * f) * gl * k, 'mint', w * env * 0.55 * f);
        }
      }
    }
  }

  // Gates
  for (let j = 0; j < geo.gates.length; j++) {
    const c = P.gates[j];
    if (c < 0.02) continue;
    const g = geo.gates[j];
    const [x, y, k] = geo.project(g.x, g.y);
    const r = 8.5 * gl * k * (1 + (1 - c) * 1.6);
    const circ = 2 * Math.PI * r;
    glow(x, y, 20 * gl * k, 'pink', 0.5 * c);
    fg.push(
      `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="none" stroke="${COLORS.pink}" stroke-opacity="${n2(0.95 * c)}" stroke-width="${n1(Math.max(1.1, 1.7 * gl))}"${c < 0.98 ? ` stroke-dasharray="${n1((circ / 2) * c)} ${n1((circ / 2) * (1 - c))}"` : ''}/>`,
    );
  }

  // Satellites
  const tilt = geo.sy / geo.sx;
  for (let s = 0; s < geo.satellites.length; s++) {
    const present = P.sats[s];
    if (present < 0.02) continue;
    const sat = geo.satellites[s];
    const st = P.strength[s];
    const size = 0.5 + 0.7 * st;
    const bright = 0.22 + 0.78 * st;
    const [x, y, k] = geo.project(sat.x, sat.y);
    const color = COLORS[sat.tint];
    glow(x, y, 78 * gl * size * k * present, sat.tint, 0.7 * bright * present);
    glow(x, y, 26 * gl * size * k, sat.tint, 0.9 * bright * present);
    fg.push(`<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(38 * gl * size * k)}" ry="${n1(38 * gl * size * k * tilt)}" fill="none" stroke="${color}" stroke-opacity="${n2(0.28 * bright * present)}" stroke-width="1"/>`);
    fg.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(11 * gl * size * k)}" fill="none" stroke="${color}" stroke-opacity="${n2(0.75 * bright * present)}" stroke-width="${n1(Math.max(1, 1.3 * gl))}"/>`);
    dot(x, y, 4 * gl * size * k, '#FFFFFF', present * (0.45 + 0.55 * st));
    const orbiters = Math.min(8, Math.round(den.orbiters * (0.3 + 0.7 * st)));
    for (let i = 0; i < orbiters; i++) {
      const a = (i / orbiters) * Math.PI * 2 + s;
      const rx = (38 + 10 * (i % 3)) * gl * size * k;
      glow(x + Math.cos(a) * rx, y + Math.sin(a) * rx * tilt, 3.4 * gl, sat.tint, 0.85 * bright * present);
    }
  }

  // Core
  const orb = P.nodes[0];
  glow(cx, cy, (62 + 78 * orb + 22 * P.flow) * gl, 'mint', 0.5 + 0.35 * orb);
  glow(cx, cy, (18 + 13 * orb) * gl, 'mint', 0.95);
  dot(cx, cy, (2 + 3 * orb) * gl, '#FFFFFF', orb);
  if (P.caret > 0.02) {
    fg.push(`<rect x="${n1(cx - 1.9 * gl)}" y="${n1(cy - 15 * gl)}" width="${n1(3.8 * gl)}" height="${n1(30 * gl)}" rx="${n1(1.6 * gl)}" fill="#D6FFF1" opacity="${n2(P.caret)}"/>`);
  }
  // Chat shuttle between the cursor and the point beside it
  const shuttle = P.chat * (1 - P.flow) * (1 - 0.7 * P.state.lattice);
  if (shuttle > 0.02) {
    const side = geo.nodes[1];
    for (let t = 2; t >= 0; t--) {
      const [x, y] = geo.project(side.x * (0.62 - t * 0.05), side.y * (0.62 - t * 0.05));
      glow(x, y, (7 - 1.8 * t) * gl, 'white', shuttle * (0.9 - 0.3 * t));
    }
  }

  const stops = (c: string) =>
    `<stop offset="0" stop-color="${c}" stop-opacity="1"/><stop offset="0.18" stop-color="${c}" stop-opacity="0.55"/><stop offset="0.5" stop-color="${c}" stop-opacity="0.14"/><stop offset="1" stop-color="${c}" stop-opacity="0"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false" data-level-poster="${n2(P.progress)}" style="position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible">` +
    `<defs>` +
    `<radialGradient id="${id}-mint">${stops(COLORS.mint)}</radialGradient>` +
    `<radialGradient id="${id}-violet">${stops(COLORS.violet)}</radialGradient>` +
    `<radialGradient id="${id}-pink">${stops(COLORS.pink)}</radialGradient>` +
    `<radialGradient id="${id}-white">${stops('#FFFFFF')}</radialGradient>` +
    `<radialGradient id="${id}-field"><stop offset="0" stop-color="${COLORS.violet}" stop-opacity="0.2"/><stop offset="0.45" stop-color="${COLORS.violet}" stop-opacity="0.07"/><stop offset="1" stop-color="${COLORS.violet}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}-well"><stop offset="0" stop-color="${COLORS.mint}" stop-opacity="0.1"/><stop offset="1" stop-color="${COLORS.mint}" stop-opacity="0"/></radialGradient>` +
    `</defs>` +
    `<style>.lp-fg{transition:opacity .7s ease}[data-level-live] .lp-fg{opacity:0}</style>` +
    `<g class="lp-back">${back.join('')}</g>` +
    `<g class="lp-fg" style="mix-blend-mode:plus-lighter"><g transform="translate(${cx} ${cy}) scale(${n2(zoom)}) translate(${-cx} ${-cy})">${fg.join('')}</g></g>` +
    `</svg>`
  );
}
