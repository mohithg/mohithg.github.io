// The live level system. PixiJS arrives only through the dynamic import of
// pixi-kit inside createLevelScene, so importing this module (for levelState,
// or from a test) never pulls it in.
import type { Application, Graphics, Particle, Texture } from 'pixi.js';
import type { DimensionId } from '../../lib/ai-native/model';
import {
  DENSITY,
  GATE_ARRIVE,
  GATE_RELEASE,
  PARTICLE_CAPS,
  POSTER_TIME,
  SAT_RADIUS,
  agentDistance,
  agentPhase,
  clampProgress,
  depthScale,
  dustField,
  levelZoom,
  ORBITS,
  easeOutBack,
  loopProgress,
  loopSeed,
  particleBudget,
  routePoint,
  sceneGeometry,
  sceneParams,
  smooth,
  type LevelVariant,
  type SceneParams,
} from './level-layout';

export { levelState, type LevelState } from './level-layout';

export interface LevelScene {
  setProgress(p: number): void;
  setDims(d: Record<DimensionId, number> | null): void;
  resize(w: number, h: number): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}

export interface LevelSceneOptions {
  variant: LevelVariant;
  reducedMotion: boolean;
  /** Cycle 0 → 5 → 0 on its own and ignore setProgress. */
  loop?: boolean;
  /** Called once if the GPU context or device is lost. The caller should dispose and show the poster. */
  onLost?: () => void;
  /** Force one renderer. Default: WebGPU, then WebGL. */
  preference?: 'webgpu' | 'webgl';
}

// Colours as the BGR ints a Particle stores.
const bgr = (hex: number): number => ((hex & 0xff) << 16) | (hex & 0xff00) | ((hex >> 16) & 0xff);
const MINT = 0x00e5a0;
const VIOLET = 0x7c5cff;
const VIOLET_SOFT = 0xa088ff;
const PINK = 0xff5c8a;
const WHITE = 0xffffff;
const B_MINT = bgr(MINT);
const B_VIOLET = bgr(VIOLET);
const B_VIOLET_SOFT = bgr(VIOLET_SOFT);
const B_PINK = bgr(PINK);
const B_WHITE = WHITE;
const B_NODE = bgr(0xe8e0ff);
const TINT_RGB = { mint: MINT, violet: VIOLET, pink: PINK } as const;
const DUST_BGR = [B_MINT, B_VIOLET_SOFT, B_PINK];

const mixRgb = (a: number, b: number, t: number): number => {
  const r = ((a >> 16) & 0xff) + (((b >> 16) & 0xff) - ((a >> 16) & 0xff)) * t;
  const g = ((a >> 8) & 0xff) + (((b >> 8) & 0xff) - ((a >> 8) & 0xff)) * t;
  const bl = (a & 0xff) + ((b & 0xff) - (a & 0xff)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};

const B_WAIT = bgr(mixRgb(MINT, PINK, 0.55));

const TEX = 128;
const TRAIL_STEP = 0.008;
const RELEASE_WINDOW = 0.07;

const HAZE = [
  { x: -1.5, y: -0.7, size: 820, color: B_VIOLET, alpha: 0.13 },
  { x: 1.7, y: 0.9, size: 700, color: B_PINK, alpha: 0.07 },
  { x: 0.2, y: 0.2, size: 620, color: B_MINT, alpha: 0.085 },
  { x: 1.3, y: -1.1, size: 660, color: B_VIOLET, alpha: 0.09 },
];

interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: number }
interface Ring { x: number; y: number; age: number; life: number; r0: number; r1: number; color: number; squash: number }

export async function createLevelScene(canvas: HTMLCanvasElement, opts: LevelSceneOptions): Promise<LevelScene | null> {
  const geo = sceneGeometry(opts.variant);
  let app: Application | null = null;
  const held: { glow: Texture | null } = { glow: null };
  try {
    const kit = await import('./pixi-kit');
    app = new kit.Application();
    await app.init({
      canvas,
      backgroundAlpha: 0,
      antialias: true,
      // An explicit list: a bare 'webgpu' would also fall through to the 2D
      // canvas renderer, which cannot draw this scene.
      preference: opts.preference ? [opts.preference] : ['webgpu', 'webgl'],
      // pixi-kit registers the few extensions this scene uses.
      skipExtensionImports: true,
      // A software or blocklisted GPU gets the poster, not a slow canvas.
      failIfMajorPerformanceCaveat: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      width: Math.max(1, canvas.clientWidth || geo.width),
      height: Math.max(1, canvas.clientHeight || geo.height),
      autoStart: false,
    });
    const gpu = app.renderer as unknown as { gl?: unknown };
    if (gpu.gl && typeof WebGL2RenderingContext !== 'undefined' && !(gpu.gl instanceof WebGL2RenderingContext)) {
      throw new Error('WebGL2 unavailable');
    }
    return buildScene(kit, app, canvas, opts, held);
  } catch {
    // Anything that throws, during init or while the scene is being set up,
    // must give the GPU context back before the poster takes over.
    try {
      app?.destroy({ removeView: false }, { children: true, texture: true, textureSource: true });
    } catch {
      /* a renderer that never initialised has nothing to release */
    } finally {
      try {
        held.glow?.destroy(true);
      } catch {
        /* already destroyed with the stage */
      }
    }
    return null;
  }
}

function buildScene(
  pixi: typeof import('./pixi-kit'),
  pixiApp: Application,
  canvas: HTMLCanvasElement,
  opts: LevelSceneOptions,
  held: { glow: Texture | null },
): LevelScene {
  const { variant } = opts;
  const geo = sceneGeometry(variant);
  const den = DENSITY[variant];
  const gl = geo.glow;

  // One shared glow texture: a hot centre with a long soft skirt. Layering a
  // small bright sprite over a large dim one reads as bloom under additive blending.
  const texCanvas = document.createElement('canvas');
  texCanvas.width = texCanvas.height = TEX;
  const ctx = texCanvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(TEX / 2, TEX / 2, 0, TEX / 2, TEX / 2, TEX / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.08, 'rgba(255,255,255,0.86)');
    g.addColorStop(0.2, 'rgba(255,255,255,0.5)');
    g.addColorStop(0.42, 'rgba(255,255,255,0.19)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.045)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, TEX, TEX);
  }
  const glowTex = pixi.Texture.from(texCanvas);
  held.glow = glowTex;

  const root = new pixi.Container();
  const lines: Graphics = new pixi.Graphics();
  const rings: Graphics = new pixi.Graphics();
  const cloud = new pixi.ParticleContainer({
    texture: glowTex,
    dynamicProperties: { position: true, vertex: true, rotation: false, uvs: false, color: true },
  });
  lines.blendMode = 'add';
  rings.blendMode = 'add';
  cloud.blendMode = 'add';
  root.addChild(lines, cloud, rings);
  pixiApp.stage.addChild(root);

  // A fixed pool, sized by the budget and never above the variant's cap.
  const budget = particleBudget(variant);
  const capacity = Math.min(PARTICLE_CAPS[variant], Object.values(budget).reduce((a, n) => a + n, 0));
  const pool: Particle[] = [];
  for (let i = 0; i < capacity; i++) {
    const p = new pixi.Particle({ texture: glowTex, anchorX: 0.5, anchorY: 0.5, alpha: 0 });
    pool.push(p);
    cloud.addParticle(p);
  }
  canvas.dataset.particles = String(capacity);
  canvas.dataset.renderer = pixiApp.renderer.name;
  let used = 0;
  let usedLast = 0;
  const put = (x: number, y: number, size: number, color: number, alpha: number): void => {
    if (used >= capacity || alpha <= 0.004 || size <= 0) return;
    const p = pool[used++];
    p.x = x;
    p.y = y;
    p.scaleX = p.scaleY = size / TEX;
    p.color = color + (((alpha >= 1 ? 1 : alpha) * 255) << 24);
  };

  const dust = dustField(variant);
  const sparks: Spark[] = [];
  const shocks: Ring[] = [];
  const maxSparks = den.sparks;

  // State
  let dims: Record<DimensionId, number> | null = null;
  let target = 0;
  let shown = 0;
  let seeded = false;
  let time = POSTER_TIME; // start on the poster's frame so the fade-in lines up
  let loopClock = 0;
  let disposed = false;
  let armed = false; // events fire only once a first frame has set the baselines
  const P: SceneParams = sceneParams(0, null);
  const prevGates = new Float32Array(12);
  const prevLanes = new Float32Array(12);
  const prevSats = new Float32Array(6);
  const prevNodes = new Float32Array(19);
  const released = new Uint8Array(12);

  // The frame is fitted into the canvas the way the poster's viewBox is ("meet").
  let viewW = geo.width;
  let viewH = geo.height;
  let fitScale = 1;
  const fit = (w: number, h: number): void => {
    viewW = w;
    viewH = h;
    fitScale = Math.min(w / geo.width, h / geo.height);
  };

  // Projection of a lattice point, results in px/py/pk.
  let rotC = 1;
  let rotS = 0;
  let px = 0;
  let py = 0;
  let pk = 1;
  const proj = (x: number, y: number): void => {
    const ry = x * rotS + y * rotC;
    px = geo.cx + (x * rotC - y * rotS) * geo.sx;
    py = geo.cy + ry * geo.sy;
    pk = depthScale(ry);
  };
  const pt: [number, number] = [0, 0];

  const burst = (x: number, y: number, n: number, color: number, speed: number, dirX = 0, dirY = 0): void => {
    for (let i = 0; i < n && sparks.length < maxSparks; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * v + dirX * speed,
        vy: Math.sin(a) * v * 0.8 + dirY * speed,
        age: 0,
        life: 0.5 + Math.random() * 0.7,
        size: (5 + Math.random() * 7) * gl,
        color,
      });
    }
  };
  const shock = (x: number, y: number, r0: number, r1: number, color: number, life: number, squash = 1): void => {
    if (shocks.length < 24) shocks.push({ x, y, age: 0, life, r0, r1, color, squash });
  };

  const draw = (dt: number): void => {
    sceneParams(shown, dims, P);
    const flow = P.flow;
    const lattice = P.state.lattice;
    const fleet = (P.state.lanes - 1) / 11;
    const rot = 0.045 * Math.sin((time - POSTER_TIME) * 0.2);
    rotC = Math.cos(rot);
    rotS = Math.sin(rot);
    const tilt = geo.sy / geo.sx;
    used = 0;
    lines.clear();
    rings.clear();

    // Camera: close on the lone cursor, pulling back as the system grows.
    const zoom = fitScale * levelZoom(shown, !!dims);
    root.scale.set(zoom);
    root.position.set(viewW / 2 - geo.cx * zoom, viewH / 2 - geo.cy * zoom);
    for (let i = 0; i < ORBITS.length; i++) {
      lines.ellipse(geo.cx, geo.cy, ORBITS[i][0] * geo.sx, ORBITS[i][0] * geo.sy).stroke({ width: 1, color: 0xf5f5f0, alpha: ORBITS[i][1], pixelLine: true });
    }

    // Haze: four huge, faint clouds drifting behind everything. They deepen as the system grows.
    const haze = 0.45 + 0.55 * (shown / 5);
    for (let i = 0; i < HAZE.length; i++) {
      const h = HAZE[i];
      const w = time * 0.11 + i * 1.9;
      put(
        geo.cx + (h.x + 0.35 * Math.sin(w)) * geo.sx,
        geo.cy + (h.y + 0.3 * Math.cos(w * 0.8)) * geo.sy,
        h.size * gl,
        h.color,
        h.alpha * haze * (0.85 + 0.15 * Math.sin(w * 1.7)),
      );
    }

    // Dust: slow drift and twinkle, a little denser as the system grows.
    const dustGain = 0.55 + 0.45 * (shown / 5);
    for (let i = 0; i < dust.length; i++) {
      const d = dust[i];
      const w = time * d.speed + d.phase;
      put(
        d.x + Math.sin(w * 0.6) * 14 * gl,
        d.y + Math.cos(w * 0.45) * 9 * gl,
        d.size * 2,
        DUST_BGR[d.tint],
        d.alpha * dustGain * (0.62 + 0.38 * Math.sin(w * 2.2)),
      );
    }

    // Lattice edges, each drawing in from its inner end, with a shimmer travelling along some.
    const lineW = Math.max(0.8, 1.1 * gl);
    for (let i = 0; i < geo.edges.length; i++) {
      const e = geo.edges[i];
      const g = i === 0 ? Math.max(P.edges[i], P.chat) : P.edges[i];
      if (g < 0.02) continue;
      const a = geo.nodes[e.a];
      const b = geo.nodes[e.b];
      proj(a.x, a.y);
      const ax = px;
      const ay = py;
      proj(a.x + (b.x - a.x) * g, a.y + (b.y - a.y) * g);
      const breathe = 0.82 + 0.18 * Math.sin(time * 0.9 + i * 1.7);
      lines.moveTo(ax, ay).lineTo(px, py).stroke({ width: lineW, color: VIOLET_SOFT, alpha: 0.6 * g * breathe });
      if (i % den.shimmerEvery === 0 && g > 0.9) {
        const u = (time * 0.22 + i * 0.37) % 1;
        const s = Math.sin(Math.PI * u);
        put(ax + (px - ax) * u, ay + (py - ay) * u, 18 * gl, B_NODE, 0.8 * s * lattice);
      }
    }

    // Lanes: a faint mint line under each active route, drawing out as it ignites.
    const laneW = Math.max(1, 1.6 * gl);
    for (let j = 0; j < 12; j++) {
      const lane = P.lanes[j];
      const w = lane * flow;
      if (w < 0.02) continue;
      const r = geo.routes[j];
      const len = (r.baseLen + (r.fullLen - r.baseLen) * P.reach[r.sat]) * (lane < 1 ? lane : 1);
      for (let i = 0; i < r.cum.length; i++) {
        const stop = r.cum[i] >= len;
        routePoint(r, stop ? len : r.cum[i], pt);
        proj(pt[0], pt[1]);
        if (i === 0) lines.moveTo(px, py);
        else lines.lineTo(px, py);
        if (stop) break;
      }
      lines.stroke({ width: laneW, color: MINT, alpha: 0.38 * w, cap: 'round', join: 'round' });
      if (lane > 0.02 && lane < 0.98) {
        // The igniting head
        put(px, py, 56 * gl, B_MINT, 0.9 * flow);
        put(px, py, 16 * gl, B_WHITE, flow);
      }
    }

    // Nodes
    for (let i = 1; i < geo.nodes.length; i++) {
      const a = i === 1 ? Math.max(P.nodes[i], P.chat) : P.nodes[i];
      if (armed && P.nodes[i] >= 0.5 && prevNodes[i] < 0.5) {
        proj(geo.nodes[i].x, geo.nodes[i].y);
        burst(px, py, variant === 'strip' ? 1 : 4, B_VIOLET_SOFT, 46 * gl);
      }
      prevNodes[i] = P.nodes[i];
      if (a < 0.02) continue;
      proj(geo.nodes[i].x, geo.nodes[i].y);
      // Before the lattice forms, node 1 is the chat beside the cursor: draw it larger.
      const pop = easeOutBack(a) * (i === 1 ? 1 + 0.5 * P.chat * (1 - lattice) : 1);
      const pulse = 0.85 + 0.15 * Math.sin(time * 1.3 + i * 2.1);
      put(px, py, 58 * gl * pk * pop, B_VIOLET, 0.7 * a * pulse);
      put(px, py, 12 * gl * pk * pop, B_NODE, a);
    }

    // Spoke particles: run in, pause at the marker, run out. The trail
    // folds up behind a paused particle, which is what makes a queue glow.
    const n = den.agentsPerLane;
    for (let j = 0; j < 12; j++) {
      const lane = P.lanes[j];
      const w = lane * flow;
      const gate = geo.gates[j];
      const c = P.gates[j];
      let charge = 0;
      let release = 0;
      if (w >= 0.02) {
        const r = geo.routes[j];
        const len = r.baseLen + (r.fullLen - r.baseLen) * P.reach[r.sat];
        for (let m = 0; m < n; m++) {
          const u = agentPhase(time, j, m, n);
          if (u >= GATE_ARRIVE && u < GATE_RELEASE) charge = Math.max(charge, (u - GATE_ARRIVE) / (GATE_RELEASE - GATE_ARRIVE));
          else if (u >= GATE_RELEASE && u < GATE_RELEASE + RELEASE_WINDOW) release = Math.max(release, 1 - (u - GATE_RELEASE) / RELEASE_WINDOW);
          const waiting = u >= GATE_ARRIVE && u < GATE_RELEASE ? 1 : 0;
          for (let t = den.trail; t >= 0; t--) {
            const ut = u - t * TRAIL_STEP;
            if (ut < 0) continue;
            routePoint(r, agentDistance(ut, len), pt);
            proj(pt[0], pt[1]);
            const env = smooth(Math.min(1, ut / 0.06)) * smooth(Math.min(1, (1 - ut) / 0.08));
            if (t === 0) {
              put(px, py, 36 * gl * pk, waiting ? B_WAIT : B_MINT, w * env);
              put(px, py, 9 * gl * pk, B_WHITE, w * env);
            } else {
              const f = 1 - t / (den.trail + 1);
              put(px, py, (10 + 18 * f) * gl * pk, B_MINT, w * env * 0.55 * f * (waiting ? 0.35 : 1));
            }
          }
        }
      }

      // Marker: two arcs that snap shut across the path, tighten while a particle
      // pauses, and spring open in mint when it moves on.
      if (armed && c >= 0.92 && prevGates[j] < 0.92) {
        proj(gate.x, gate.y);
        burst(px, py, variant === 'strip' ? 2 : 7, B_PINK, 70 * gl);
        shock(px, py, 8 * gl, 34 * gl, PINK, 0.5);
      }
      prevGates[j] = c;
      if (armed && release > 0 && !released[j] && c > 0.9) {
        proj(gate.x, gate.y);
        burst(px, py, variant === 'strip' ? 1 : 3, B_MINT, 40 * gl, gate.dirX * 1.2, gate.dirY * 1.2 * tilt);
        shock(px, py, 8 * gl, 26 * gl, MINT, 0.45);
      }
      released[j] = release > 0 ? 1 : 0;
      if (c >= 0.02) {
        proj(gate.x, gate.y);
        const snap = easeOutBack(c);
        const radius = 8.5 * gl * pk * (1 + (1 - snap) * 1.6) * (1 - 0.16 * charge + 0.5 * release);
        const color = release > 0 ? mixRgb(PINK, MINT, release) : PINK;
        const alpha = Math.min(1, c * (0.62 + 0.38 * charge + 0.4 * release));
        put(px, py, 50 * gl * pk, bgr(color), c * (0.42 + 0.45 * charge + 0.6 * release));
        const half = (Math.PI / 2) * smooth(c) * (1 - 0.42 * release);
        const width = Math.max(1.1, 1.7 * gl);
        if (half > Math.PI / 2 - 0.02) {
          rings.circle(px, py, radius).stroke({ width, color, alpha });
        } else {
          // Arcs are centred across the path, so the opening faces along it.
          const across = Math.atan2(gate.dirX * rotS * geo.sy + gate.dirY * rotC * geo.sy, gate.dirX * rotC * geo.sx - gate.dirY * rotS * geo.sx) + Math.PI / 2;
          for (let side = 0; side < 2; side++) {
            const mid = across + side * Math.PI;
            rings
              .moveTo(px + Math.cos(mid - half) * radius, py + Math.sin(mid - half) * radius)
              .arc(px, py, radius, mid - half, mid + half)
              .stroke({ width, color, alpha, cap: 'round' });
          }
        }
      }

      if (armed && lane >= 0.05 && prevLanes[j] < 0.05 && flow > 0.5) {
        const r = geo.routes[j];
        burst(geo.cx, geo.cy, variant === 'strip' ? 2 : 8, B_MINT, 90 * gl, r.pts[2] * 1.6, r.pts[3] * 1.6 * tilt);
        shock(geo.cx, geo.cy, 14 * gl, 70 * gl, MINT, 0.6, tilt);
      }
      prevLanes[j] = lane;
    }

    // Hub pulse: once there are many spokes, rings roll out across the disc.
    if (fleet > 0.02) {
      for (let i = 0; i < 2; i++) {
        const u = (time * 0.16 + i * 0.5) % 1;
        const r = 0.2 + u * (SAT_RADIUS - 0.2);
        rings.ellipse(geo.cx, geo.cy, r * geo.sx, r * geo.sy).stroke({ width: 1, color: MINT, alpha: 0.2 * fleet * Math.sin(Math.PI * u) });
      }
    }

    // The outer ring lights up with the satellites, and lights start circling it.
    let ringGlow = 0;
    for (let s = 0; s < 6; s++) ringGlow += P.sats[s] * P.strength[s];
    ringGlow = (ringGlow / 6) * P.state.satellites;
    if (ringGlow > 0.02) {
      rings.ellipse(geo.cx, geo.cy, SAT_RADIUS * geo.sx, SAT_RADIUS * geo.sy).stroke({ width: 1, color: VIOLET_SOFT, alpha: 0.3 * ringGlow });
      for (let i = 0; i < den.runners; i++) {
        // Groups of three: a head and two fading followers.
        const tail = i % 3;
        const groups = Math.ceil(den.runners / 3);
        const aa = time * 0.11 + (Math.floor(i / 3) / groups) * Math.PI * 2 - tail * 0.022;
        proj(SAT_RADIUS * Math.cos(aa), SAT_RADIUS * Math.sin(aa));
        put(px, py, (16 - 4 * tail) * gl * pk, tail === 0 ? B_WHITE : B_VIOLET_SOFT, ringGlow * (0.8 - 0.22 * tail));
      }
    }

    // Satellites
    for (let s = 0; s < 6; s++) {
      const present = P.sats[s];
      const sat = geo.satellites[s];
      const rgb = TINT_RGB[sat.tint];
      const tint = bgr(rgb);
      if (armed && !dims && present >= 0.5 && prevSats[s] < 0.5) {
        proj(sat.x, sat.y);
        burst(px, py, variant === 'strip' ? 3 : 16, tint, 120 * gl);
        shock(px, py, 12 * gl, 110 * gl, rgb, 0.9);
        shock(px, py, 8 * gl, 60 * gl, WHITE, 0.5);
      }
      prevSats[s] = present;
      if (present < 0.02) continue;
      const st = P.strength[s];
      const size = 0.5 + 0.7 * st;
      const bright = 0.22 + 0.78 * st;
      proj(sat.x, sat.y);
      const sx = px;
      const sy = py;
      const k = pk;
      const pop = easeOutBack(present);
      const pulse = 0.86 + 0.14 * Math.sin(time * 1.1 + s * 1.9);
      put(sx, sy, 180 * gl * size * k * pop, tint, 0.62 * bright * present * pulse);
      put(sx, sy, 62 * gl * size * k * pop, tint, 0.9 * bright * present);
      put(sx, sy, 18 * gl * size * k, B_WHITE, present * (0.45 + 0.55 * st));
      rings.circle(sx, sy, 11 * gl * size * k * pop).stroke({ width: Math.max(1, 1.3 * gl), color: rgb, alpha: 0.75 * bright * present });
      rings.ellipse(sx, sy, 38 * gl * size * k, 38 * gl * size * k * tilt).stroke({ width: 1, color: rgb, alpha: 0.26 * bright * present });
      const count = Math.round(den.orbiters * (0.3 + 0.7 * st));
      for (let i = 0; i < count; i++) {
        const band = i % 3;
        const a = time * (0.5 + 0.22 * band) * (band === 1 ? -1 : 1) + i * 2.399 + s;
        const rx = (38 + 12 * band) * gl * size * k;
        const front = Math.sin(a);
        put(
          sx + Math.cos(a) * rx,
          sy + front * rx * tilt,
          (7 + 3.5 * front) * gl,
          i % 4 === 0 ? B_WHITE : tint,
          present * bright * (0.55 + 0.35 * front),
        );
      }
    }

    // Hub: a blinking caret that swells into an orb.
    const orb = P.nodes[0];
    const beat = 0.9 + 0.1 * Math.sin(time * 1.6);
    const blink = 0.3 + 0.7 * smooth(Math.min(1, Math.max(0, 0.5 + 1.6 * Math.sin(time * 5.2))));
    const lit = 1 - P.caret * (1 - blink);
    put(geo.cx, geo.cy, (170 + 170 * orb + 60 * flow + 60 * fleet) * gl, B_MINT, (0.5 + 0.3 * orb) * beat * (0.55 + 0.45 * lit));
    put(geo.cx, geo.cy, (64 + 40 * orb) * gl, B_MINT, 0.95 * (0.5 + 0.5 * lit));
    put(geo.cx, geo.cy, (22 + 14 * orb) * gl, B_WHITE, 0.9 * orb);
    put(geo.cx, geo.cy, 70 * gl, B_WHITE, 0.35 * orb * beat);
    if (P.caret > 0.02) {
      rings
        .roundRect(geo.cx - 1.9 * gl, geo.cy - 15 * gl, 3.8 * gl, 30 * gl, 1.6 * gl)
        .fill({ color: 0xd6fff1, alpha: P.caret * blink });
    }

    // L1: a shuttle between the cursor and the point beside it. Paste out, paste back.
    const shuttle = P.chat * (1 - flow) * (1 - 0.7 * lattice);
    if (shuttle > 0.02) {
      const side = geo.nodes[1];
      for (let t = 2; t >= 0; t--) {
        const u = 0.14 + 0.72 * (0.5 - 0.5 * Math.cos((time - t * 0.07) * 2.1));
        proj(side.x * u, side.y * u);
        put(px, py, (18 - 4 * t) * gl, B_WHITE, shuttle * (0.9 - 0.3 * t));
      }
    }

    // Sparks and shock rings from the moments above.
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.age += dt;
      if (sp.age >= sp.life) {
        sparks[i] = sparks[sparks.length - 1];
        sparks.pop();
        continue;
      }
      const drag = Math.exp(-2.4 * dt);
      sp.vx *= drag;
      sp.vy *= drag;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      const f = 1 - sp.age / sp.life;
      put(sp.x, sp.y, sp.size * (0.6 + 0.4 * f), sp.color, f * f);
    }
    for (let i = shocks.length - 1; i >= 0; i--) {
      const sh = shocks[i];
      sh.age += dt;
      if (sh.age >= sh.life) {
        shocks[i] = shocks[shocks.length - 1];
        shocks.pop();
        continue;
      }
      const f = sh.age / sh.life;
      const e = 1 - (1 - f) * (1 - f);
      const r = sh.r0 + (sh.r1 - sh.r0) * e;
      rings.ellipse(sh.x, sh.y, r, r * sh.squash).stroke({ width: Math.max(1, 1.6 * gl * (1 - f)), color: sh.color, alpha: 0.8 * (1 - f) });
    }

    for (let i = used; i < usedLast; i++) {
      pool[i].color = 0;
      pool[i].scaleX = pool[i].scaleY = 0;
    }
    usedLast = used;
    armed = true;
  };

  const tick = (): void => {
    if (disposed) return;
    const dt = Math.min(0.05, pixiApp.ticker.deltaMS / 1000);
    time += dt;
    if (opts.loop) {
      loopClock += dt;
      shown = loopProgress(loopClock);
    } else {
      // Ease toward the target, but never so fast that a jump skips the moments in between.
      const diff = target - shown;
      const step = Math.min(Math.abs(diff), dt * Math.max(0.5, Math.abs(diff) * 1.7));
      shown += Math.sign(diff) * step;
    }
    draw(dt);
  };

  fit(pixiApp.renderer.width / pixiApp.renderer.resolution, pixiApp.renderer.height / pixiApp.renderer.resolution);

  let lostFired = false;
  const lost = (): void => {
    if (disposed || lostFired) return;
    lostFired = true;
    opts.onLost?.();
  };
  canvas.addEventListener('webglcontextlost', lost);
  const device = (pixiApp.renderer as unknown as { gpu?: { device?: { lost?: Promise<{ reason?: string }> } } }).gpu?.device;
  device?.lost?.then((info) => {
    if (info?.reason !== 'destroyed') lost();
  }).catch(() => {});

  pixiApp.ticker.add(tick);
  draw(0);
  if (opts.reducedMotion) pixiApp.render();
  else pixiApp.ticker.start();
  canvas.dataset.state = opts.reducedMotion ? 'still' : 'running';

  return {
    setProgress(p) {
      target = clampProgress(p);
      if (!seeded) {
        // The first value is where the poster already is: start there, no replay.
        seeded = true;
        shown = target;
        armed = false;
        // A loop starts from the level the poster drew, not from L0.
        if (opts.loop) {
          loopClock = loopSeed(target);
          shown = loopProgress(loopClock);
        }
      }
      if (opts.reducedMotion && !disposed) {
        shown = target;
        draw(0);
        pixiApp.render();
      }
    },
    setDims(d) {
      dims = d;
      if (opts.reducedMotion && !disposed) {
        draw(0);
        pixiApp.render();
      }
    },
    resize(w, h) {
      if (disposed || w < 1 || h < 1) return;
      pixiApp.renderer.resize(w, h);
      fit(w, h);
      if (!pixiApp.ticker.started) {
        draw(0);
        pixiApp.render();
      }
    },
    pause() {
      if (disposed) return;
      pixiApp.ticker.stop();
      canvas.dataset.state = 'paused';
    },
    resume() {
      if (disposed || opts.reducedMotion) return;
      pixiApp.ticker.start();
      canvas.dataset.state = 'running';
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      // Before destroy: releasing a WebGL context fires this very event.
      canvas.removeEventListener('webglcontextlost', lost);
      pixiApp.ticker.stop();
      pixiApp.ticker.remove(tick);
      try {
        // Detach the shared texture first: destroying it while the particle
        // shader still binds it makes pixi warn. It goes once the renderer has.
        cloud.removeParticles();
        cloud.texture = null as unknown as typeof glowTex;
        pixiApp.destroy({ removeView: false }, { children: true, texture: true, textureSource: true });
      } catch {
        /* already torn down by a lost context */
      } finally {
        // Always, or the texture stays in pixi's global cache.
        try {
          glowTex.destroy(true);
        } catch {
          /* its source went with the renderer */
        }
      }
    },
  };
}
