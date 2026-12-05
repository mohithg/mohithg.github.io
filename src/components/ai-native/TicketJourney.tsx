import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { animate, useReducedMotion } from 'motion/react';

// One ticket through the company's own process, drawn as a technical drawing:
// six thin plates in an exploded axonometric stack, a centre line through
// their apertures, callouts on leader lines, and one refusal loop. The first
// frame is plain server HTML; the island adds stepping and the cards.

type Pt = readonly [number, number];
type Kind = 'source' | 'step' | 'sink';
type Glyph = 'ring' | 'diamond' | 'hex' | 'square' | 'tri' | 'pent';

interface JourneyNode {
  id: string;
  name: string;
  kind: Kind;
  /** The small label on the card row: what the text is. */
  row: string;
  text: string;
  glyph?: Glyph;
}

const ring = (n: number, r: number, a0 = -Math.PI / 2) =>
  Array.from({ length: n }, (_, i): Pt => [r * Math.cos(a0 + (i / n) * Math.PI * 2), r * Math.sin(a0 + (i / n) * Math.PI * 2)]);
/** Each step's aperture: the hole cut through its plate, in the level system's glyphs. */
const GLYPH_SHAPE: Record<Glyph, readonly Pt[]> = {
  ring: ring(28, 11),
  diamond: ring(4, 13),
  hex: ring(6, 12.5),
  square: ring(4, 14.1, -Math.PI / 4),
  tri: [
    [0, -13],
    [11.5, 7],
    [-11.5, 7],
  ],
  pent: ring(5, 12.5),
};

export const JOURNEY: readonly JourneyNode[] = [
  { id: 'ticket', name: 'Ticket', kind: 'source', row: 'in', text: 'From your tracker, written the way your team already writes them.' },
  { id: 'context', name: 'Context', kind: 'step', glyph: 'ring', row: 'yours', text: 'Your docs, your codebase, the decisions behind them. The agent starts where your senior engineer would, not from zero.' },
  { id: 'style', name: 'Your style', kind: 'step', glyph: 'diamond', row: 'yours', text: 'Your patterns, your architecture, your naming. The code reads like your team wrote it.' },
  { id: 'ci', name: 'Tests & CI', kind: 'step', glyph: 'hex', row: 'yours', text: "Your test suite and your pipeline. If it fails your CI, it goes back, the same as a person's work would." },
  { id: 'security', name: 'Security', kind: 'step', glyph: 'square', row: 'yours', text: 'Your security and compliance checks. Nothing skips them because it was a quick fix.' },
  { id: 'qa', name: 'QA', kind: 'step', glyph: 'tri', row: 'yours', text: 'Your QA bar, on a running build. It is tested the way your team tests, before anyone reads the diff.' },
  { id: 'review', name: 'Review rules', kind: 'step', glyph: 'pent', row: 'yours', text: 'Your review standards and code owners. The right people see the right changes.' },
  { id: 'pr', name: 'Pull request', kind: 'sink', row: 'out', text: 'A pull request in your repo, ready to merge. A person on your team makes the call.' },
];
const END = JOURNEY.length - 1;
/** The step that refuses on the first pass: the company's CI. */
const REFUSER = 3;
/** Edge indices from node `a` to node `b`. */
const run = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

type Via = readonly number[] | 'loop';
interface Stop {
  node: number;
  /** The edges travelled to get here (edge i runs node i to i + 1), or the loop back. */
  via?: Via;
  label: string;
  say: string;
}

const STOPS: readonly Stop[] = [
  { node: 0, label: 'Ticket', say: 'A ticket comes in from your tracker. One agent takes the whole of it, start to finish.' },
  {
    node: 1,
    via: [0],
    label: 'Context',
    say: 'It reads what your company already knows: your docs, your code, and the decisions behind them.',
  },
  { node: REFUSER, via: run(1, REFUSER), label: 'Refused', say: 'It writes the change your way. Then your CI says no, and nothing lands.' },
  { node: 0, via: 'loop', label: 'Sent back', say: 'Back to the agent, as it would be for a person. Here it costs minutes, and nobody has to chase it.' },
  {
    node: END - 1,
    via: run(0, END - 1),
    label: 'Through',
    say: 'The next pass clears every step your company already has. Your team changes nothing. The agents learn your way.',
  },
  {
    node: END,
    via: [END - 1],
    label: 'Pull request',
    say: 'A pull request lands in your repo. A person on your team reads it and makes the call.',
  },
];
const LAST = STOPS.length - 1;
const REFUSED_AT = 2;
const SENT_BACK = 3;
const THROUGH = 4;


type V3 = readonly [number, number, number];
type Bez = readonly [Pt, Pt, Pt, Pt];

/** An axonometric camera: where one unit along each world axis lands on screen. */
interface Basis {
  o: Pt;
  x: Pt;
  y: Pt;
  z: Pt;
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const vec = (b: Basis, [x, y, z]: V3): Pt => [x * b.x[0] + y * b.y[0] + z * b.z[0], x * b.x[1] + y * b.y[1] + z * b.z[1]];
const at = (b: Basis, p: V3): Pt => {
  const [dx, dy] = vec(b, p);
  return [r1(b.o[0] + dx), r1(b.o[1] + dy)];
};
const unit = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const poly = (pts: readonly Pt[]) => `M${pts.map((p) => `${p[0]} ${p[1]}`).join('L')}Z`;
const line = (pts: readonly Pt[]) => `M${pts.map((p) => `${p[0]} ${p[1]}`).join('L')}`;

interface Plate {
  face: readonly Pt[];
  back: readonly Pt[];
  inset: readonly Pt[];
  hole: readonly Pt[] | null;
  /** Where the leader line starts. */
  anchor: Pt;
  num: Pt;
  bottom: number;
  /** Screen offsets: when the stack separates, and when this plate is lifted. */
  spread: Pt;
  lift: Pt;
}

interface PlateSpec {
  b: Basis;
  c: V3;
  /** Half-axes of the plate. Glyphs lie along `ga` (across) and `gb` (down). */
  u: V3;
  v: V3;
  ga: V3;
  gb: V3;
  /** Toward the viewer, and the plate's thickness along it. */
  n: V3;
  t: number;
  glyph: Glyph | null;
  hs: number;
  spread: V3;
  lift: V3;
  anchor: (face: readonly Pt[]) => Pt;
  num: (face: readonly Pt[]) => Pt;
}

function plate(s: PlateSpec): Plate {
  const corners: V3[] = [add(add(s.c, s.u), s.v), add(add(s.c, s.u), s.v, -1), add(add(s.c, s.u, -1), s.v, -1), add(add(s.c, s.u, -1), s.v)];
  const face = corners.map((k) => at(s.b, k));
  const back = corners.map((k) => at(s.b, add(k, s.n, -s.t)));
  const inset = corners.map((k) => at(s.b, add(s.c, add(k, s.c, -1), 0.8)));
  const hole = s.glyph
    ? GLYPH_SHAPE[s.glyph].map(([gx, gy]) => at(s.b, add(add(s.c, s.ga, gx * s.hs), s.gb, gy * s.hs)))
    : null;
  const [sx, sy] = vec(s.b, s.spread);
  const [lx, ly] = vec(s.b, s.lift);
  return {
    face,
    back,
    inset,
    hole,
    anchor: s.anchor(face),
    num: s.num(face),
    bottom: Math.max(...face.map((p) => p[1]), ...back.map((p) => p[1])),
    spread: [r1(sx), r1(sy)],
    lift: [r1(lx), r1(ly)],
  };
}

interface Callout {
  anchor: Pt;
  /** The leader's bend, then the label's start; the shelf runs under the label. */
  path: readonly Pt[];
  text: Pt;
}

interface Layout {
  id: 'wide' | 'tall';
  w: number;
  h: number;
  pts: readonly Pt[];
  plates: readonly Plate[];
  callouts: readonly Callout[];
  edges: readonly Bez[];
  /** The centre line, drawn past both ends. */
  axis: readonly Pt[];
  loop: readonly Bez[];
  loopLabel: { at: Pt; anchor: 'middle'; text: string; rotate: number };
  verdict: Pt;
  /** A dimension line over the six plates. */
  span: { from: Pt; to: Pt } | null;
  hits: readonly { x: number; y: number; w: number; h: number }[];
}

const straight = (a: Pt, b: Pt): Bez => [a, [r1(a[0] + (b[0] - a[0]) / 3), r1(a[1] + (b[1] - a[1]) / 3)], [r1(a[0] + ((b[0] - a[0]) * 2) / 3), r1(a[1] + ((b[1] - a[1]) * 2) / 3)], b];
const polyBez = (pts: readonly Pt[]) => pts.slice(0, -1).map((p, i) => straight(p, pts[i + 1]));
const mono = (s: string, size: number) => s.length * size * 0.6;
const highest = (f: readonly Pt[]) => f.reduce((m, p) => (p[1] < m[1] ? p : m));
const rightmost = (f: readonly Pt[]) => f.reduce((m, p) => (p[0] > m[0] ? p : m));
const leftmost = (f: readonly Pt[]) => f.reduce((m, p) => (p[0] < m[0] ? p : m));
const lowest = (f: readonly Pt[]) => f.reduce((m, p) => (p[1] > m[1] ? p : m));

// Wide: plates stand across a centre line that runs down and to the right.
const WB: Basis = { o: [288, 236], x: [0.906, 0.179], y: [-0.423, 0.383], z: [0, -0.906] };
const WIDE_X = [-200, 0, 115, 230, 345, 460, 575, 775];
const WIDE_LABEL_Y = 82;
const wide = (): Layout => {
  const plates = JOURNEY.map((node, i) => {
    const small = node.kind !== 'step';
    return plate({
      b: WB,
      c: [WIDE_X[i], 0, 0],
      u: [0, small ? 46 : 75, 0],
      v: [0, 0, small ? -34 : -70],
      ga: [0, 1, 0],
      gb: [0, 0, -1],
      n: [1, 0, 0],
      t: small ? 5 : 7,
      glyph: node.glyph ?? null,
      hs: 1.45,
      spread: [small ? 0 : (i - 3.5) * 8, 0, 0],
      lift: [0, 0, 10],
      anchor: highest,
      num: (f) => {
        const p = lowest(f);
        return [r1(p[0] + 8), r1(p[1] - 12)];
      },
    });
  });
  const pts = WIDE_X.map((x) => at(WB, [x, 0, 0]));
  const callouts = plates.map((p, i): Callout => {
    const [ax, ay] = p.anchor;
    return {
      anchor: [ax, ay],
      path: [
        [ax, ay - 6],
        [ax, WIDE_LABEL_Y],
        [r1(ax + 10 + mono(JOURNEY[i].name, 12)), WIDE_LABEL_Y],
      ],
      text: [r1(ax + 6), WIDE_LABEL_Y - 7],
    };
  });
  const drop = 124;
  const rp = pts[REFUSER];
  const tp = pts[0];
  const loopPts: Pt[] = [rp, [rp[0], r1(rp[1] + drop)], [tp[0], r1(tp[1] + drop)], tp];
  const mid: Pt = [(rp[0] + tp[0]) / 2, (rp[1] + tp[1]) / 2 + drop];
  const angle = (Math.atan2(WB.x[1], WB.x[0]) * 180) / Math.PI;
  const a0 = at(WB, [WIDE_X[0] - 90, 0, 0]);
  const a1 = at(WB, [WIDE_X[END] + 90, 0, 0]);
  return {
    id: 'wide',
    w: 1120,
    h: 452,
    pts,
    plates,
    callouts,
    edges: pts.slice(0, -1).map((p, i) => straight(p, pts[i + 1])),
    axis: [a0, a1],
    loop: polyBez(loopPts),
    loopLabel: { at: [r1(mid[0]), r1(mid[1] + 18)], anchor: 'middle', text: 'your CI says no: sent back', rotate: r1(angle) },
    verdict: [r1(callouts[REFUSER].text[0]), WIDE_LABEL_Y + 17],
    span: {
      from: [callouts[1].anchor[0], 30],
      to: [r1(callouts[6].anchor[0] + 10 + mono(JOURNEY[6].name, 12)), 30],
    },
    hits: pts.map(([x, y], i) => {
      const small = JOURNEY[i].kind !== 'step';
      const w = small ? 120 : 100;
      const h = small ? 130 : 190;
      return { x: x - w / 2, y: y - h / 2, w, h };
    }),
  };
};

// Tall: the same plates lying flat, stacked, with the ticket falling through.
const TB: Basis = { o: [136, 0], x: [0.866, 0.5], y: [-0.866, 0.5], z: [0, -1] };
const TALL_Y = [70, 150, 198, 246, 294, 342, 390, 468];
const TALL_LABEL_X = 260;
const tall = (): Layout => {
  const plates = JOURNEY.map((node, i) => {
    const small = node.kind !== 'step';
    const s = small ? 34 : 60;
    return plate({
      b: TB,
      c: [0, 0, -TALL_Y[i]],
      u: [s, 0, 0],
      v: [0, s, 0],
      ga: unit([1, -1, 0]),
      gb: unit([1, 1, 0]),
      n: [0, 0, 1],
      t: small ? 4 : 5,
      glyph: node.glyph ?? null,
      hs: 1.25,
      spread: [0, 0, small ? 0 : -(i - 3.5) * 6],
      lift: [0, 0, 9],
      anchor: rightmost,
      num: (f) => {
        // Below the corner, clear of the refusal loop that leaves from it.
        const p = leftmost(f);
        return [r1(p[0] + 30), r1(p[1] + 14)];
      },
    });
  });
  const pts = TALL_Y.map((y): Pt => [TB.o[0], y]);
  const callouts = plates.map((p): Callout => {
    const [ax, ay] = p.anchor;
    return { anchor: [ax, ay], path: [[ax + 5, ay], [TALL_LABEL_X - 4, ay]], text: [TALL_LABEL_X, r1(ay + 4)] };
  });
  const rp = pts[REFUSER];
  const tp = pts[0];
  const lx = 12;
  return {
    id: 'tall',
    w: 360,
    h: 524,
    pts,
    plates,
    callouts,
    edges: pts.slice(0, -1).map((p, i) => straight(p, pts[i + 1])),
    axis: [
      [TB.o[0], 18],
      [TB.o[0], 512],
    ],
    loop: polyBez([rp, [lx, rp[1]], [lx, tp[1]], tp]),
    loopLabel: { at: [lx + 13, r1((rp[1] + tp[1]) / 2)], anchor: 'middle', text: 'sent back', rotate: -90 },
    verdict: [TALL_LABEL_X, r1(pts[REFUSER][1] + 18)],
    span: null,
    hits: pts.map(([x, y], i) => {
      const small = JOURNEY[i].kind !== 'step';
      const w = small ? 130 : 210;
      const h = small ? 62 : 48;
      return { x: x - w / 2, y: y - h / 2, w, h };
    }),
  };
};

const WIDE = wide();
const TALL = tall();
const LAYOUTS = [WIDE, TALL] as const;

const bezD = ([a, b, c, d]: Bez) => `M${a[0]} ${a[1]}C${b[0]} ${b[1]} ${c[0]} ${c[1]} ${d[0]} ${d[1]}`;
const runD = (segs: readonly Bez[]) => segs.map((s, i) => (i === 0 ? bezD(s) : bezD(s).replace(/^M[^C]*/, ''))).join('');
function bezAt([a, b, c, d]: Bez, t: number): [number, number] {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  return [w0 * a[0] + w1 * b[0] + w2 * c[0] + w3 * d[0], w0 * a[1] + w1 * b[1] + w2 * c[1] + w3 * d[1]];
}
const segmentsOf = (layout: Layout, via: Via): readonly Bez[] => (via === 'loop' ? layout.loop : via.map((i) => layout.edges[i]));
/** A point `t` of the way along a run of segments, at an even speed along their length. */
function runAt(segs: readonly Bez[], t: number): [number, number] {
  const lens = segs.map(([a, , , d]) => Math.hypot(d[0] - a[0], d[1] - a[1]) || 1);
  let left = t * lens.reduce((s, l) => s + l, 0);
  for (let k = 0; k < segs.length; k++) {
    if (left <= lens[k] || k === segs.length - 1) return bezAt(segs[k], Math.min(1, left / lens[k]));
    left -= lens[k];
  }
  return bezAt(segs[segs.length - 1], 1);
}

const KIND_LABEL: Record<Kind, string> = { source: 'start', step: 'your process', sink: 'your team' };
const cardName = (n: JourneyNode) => n.name;
const hitLabel = (n: JourneyNode) => `${n.name}: what happens here`;
/** The CSS offsets a plate, its callout and a resting token share. */
const offsets = (p: Plate) => ({ '--sx': p.spread[0], '--sy': p.spread[1], '--lx': p.lift[0], '--ly': p.lift[1] }) as CSSProperties;
const partNo = (i: number) => String(i).padStart(2, '0');
/** Back to front: the wide stack runs toward the viewer, the tall one away. */
const ORDER = {
  wide: JOURNEY.map((_, i) => i),
  tall: JOURNEY.map((_, i) => END - i),
};

export default function TicketJourney() {
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, '');
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  const [peek, setPeek] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const prev = useRef(0);
  const tokens = useRef<Record<string, SVGGElement | null>>({});

  const place = useCallback((via: Via | null, t: number, node: number) => {
    for (const layout of LAYOUTS) {
      const [x, y] = via === null ? layout.pts[node] : runAt(segmentsOf(layout, via), t);
      tokens.current[layout.id]?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    }
  }, []);

  // Move the token along the run between the previous stop and this one.
  useEffect(() => {
    const from = prev.current;
    prev.current = step;
    if (from === step) return;
    const forward = step > from;
    const via = STOPS[forward ? step : from].via;
    if (Math.abs(step - from) !== 1 || reduced || via === undefined) {
      place(null, 0, STOPS[step].node);
      return;
    }
    const runs = via === 'loop' ? 1.6 : via.length;
    const controls = animate(0, 1, {
      duration: Math.min(1.8, 0.45 + 0.3 * runs),
      ease: [0.65, 0, 0.35, 1],
      onUpdate: (v) => place(via, forward ? v : 1 - v, 0),
      onComplete: () => place(null, 0, STOPS[step].node),
    });
    return () => controls.stop();
  }, [step, reduced, place]);

  const go = (next: number) => {
    setPinned(null);
    setStep(Math.max(0, Math.min(LAST, next)));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') go(step + 1);
    else if (e.key === 'ArrowLeft') go(step - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(LAST);
    else return;
    e.preventDefault();
  };

  const stop = STOPS[step];
  const travelled = STOPS.slice(0, step + 1).flatMap((s) => (Array.isArray(s.via) ? s.via : []));
  const visited = new Set([0, stop.node, ...travelled.flatMap((i) => [i, i + 1])]);
  const edgeLit = (i: number) => travelled.includes(i);
  const loopLit = step >= SENT_BACK;
  // Steps the token has got past on the pass it is on.
  const cleared = (i: number) =>
    JOURNEY[i].kind === 'step' && (step >= THROUGH || (step === REFUSED_AT && i < REFUSER));
  const refused = step === REFUSED_AT || step === SENT_BACK;
  const active = peek ?? pinned ?? stop.node;
  const verdict = step >= THROUGH ? 'passed' : step >= REFUSED_AT ? 'refused' : null;
  const litEdges = (layout: Layout) =>
    layout.edges.map((edge, i) => (
      <path key={i} className="tj-edge-lit" d={bezD(edge)} pathLength={1} data-on={edgeLit(i) ? '' : undefined} />
    ));

  return (
    <div className="tj" onKeyDown={onKeyDown} data-step={step}>
      <div className="tj-bar">
        <span className="tj-bar-title">one ticket through your process</span>
        <span className="tj-bar-hint" aria-hidden>
          <kbd>←</kbd>
          <kbd>→</kbd> step · hover or tap a step
        </span>
      </div>

      {LAYOUTS.map((layout) => {
        const id = (s: string) => `tj-${uid}-${layout.id}-${s}`;
        return (
          <div key={layout.id} className={`tj-map tj-map-${layout.id}`} style={{ aspectRatio: `${layout.w} / ${layout.h}` }}>
            <svg viewBox={`0 0 ${layout.w} ${layout.h}`} aria-hidden focusable="false">
              <defs>
                <pattern id={id('grid')} width="16" height="16" patternUnits="userSpaceOnUse">
                  <path d="M16 0H0V16" className="tj-grid-minor" />
                </pattern>
                <pattern id={id('grid5')} width="80" height="80" patternUnits="userSpaceOnUse">
                  <path d="M80 0H0V80" className="tj-grid-major" />
                </pattern>
                <pattern id={id('hatch')} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)">
                  <line x1="0" y1="0" x2="0" y2="5" className="tj-hatch" />
                </pattern>
                <radialGradient id={id('fade')}>
                  <stop offset="0.35" stopColor="#fff" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </radialGradient>
                <mask id={id('mask')}>
                  <rect width={layout.w} height={layout.h} fill={`url(#${id('fade')})`} />
                </mask>
                <radialGradient id={id('glow')}>
                  <stop offset="0" stopColor="var(--tj-mint)" stopOpacity="0.55" />
                  <stop offset="0.35" stopColor="var(--tj-mint)" stopOpacity="0.16" />
                  <stop offset="1" stopColor="var(--tj-mint)" stopOpacity="0" />
                </radialGradient>
              </defs>

              <g className="tj-paper" mask={`url(#${id('mask')})`}>
                <rect width={layout.w} height={layout.h} fill={`url(#${id('grid')})`} />
                <rect width={layout.w} height={layout.h} fill={`url(#${id('grid5')})`} />
              </g>
              <path
                className="tj-crop"
                d={[
                  [10, 10, 1, 1],
                  [layout.w - 10, 10, -1, 1],
                  [10, layout.h - 10, 1, -1],
                  [layout.w - 10, layout.h - 10, -1, -1],
                ]
                  .map(([x, y, sx, sy]) => `M${x} ${y + sy * 12}V${y}H${x + sx * 12}`)
                  .join('')}
              />

              {layout.span && (
                <g className="tj-span">
                  <path
                    d={`M${layout.span.from[0]} ${layout.span.from[1] - 6}v12M${layout.span.to[0]} ${layout.span.to[1] - 6}v12`}
                  />
                  <path
                    d={`M${layout.span.from[0]} ${layout.span.from[1]}H${(layout.span.from[0] + layout.span.to[0]) / 2 - 56}M${(layout.span.from[0] + layout.span.to[0]) / 2 + 56} ${layout.span.to[1]}H${layout.span.to[0]}`}
                  />
                  <path
                    className="tj-span-arrow"
                    d={`M${layout.span.from[0] + 7} ${layout.span.from[1] - 3}L${layout.span.from[0]} ${layout.span.from[1]}L${layout.span.from[0] + 7} ${layout.span.from[1] + 3}M${layout.span.to[0] - 7} ${layout.span.to[1] - 3}L${layout.span.to[0]} ${layout.span.to[1]}L${layout.span.to[0] - 7} ${layout.span.to[1] + 3}`}
                  />
                  <text x={(layout.span.from[0] + layout.span.to[0]) / 2} y={layout.span.from[1] + 4} textAnchor="middle">
                    your process
                  </text>
                </g>
              )}

              {/* Wide, the lit path runs behind the plates and shows through their
                  apertures. Tall, the plates overlap too much for that, so it runs on top. */}
              {layout.id === 'wide' && litEdges(layout)}

              {ORDER[layout.id].map((i) => {
                const node = JOURNEY[i];
                const p = layout.plates[i];
                return (
                  <g
                    key={node.id}
                    className="tj-node"
                    data-kind={node.kind}
                    data-visited={visited.has(i) ? '' : undefined}
                    data-current={stop.node === i ? '' : undefined}
                    data-active={active === i ? '' : undefined}
                    data-cleared={cleared(i) ? '' : undefined}
                    data-refused={refused && i === REFUSER ? '' : undefined}
                    style={offsets(p)}
                  >
                    <g className="tj-plate tj-follow">
                      <path className="tj-back" d={`${poly(p.back)}${p.face.map((f, k) => `M${f[0]} ${f[1]}L${p.back[k][0]} ${p.back[k][1]}`).join('')}`} />
                      <path className="tj-face" d={p.hole ? `${poly(p.face)}${poly(p.hole)}` : poly(p.face)} fillRule="evenodd" />
                      <path className="tj-fill" d={p.hole ? `${poly(p.face)}${poly(p.hole)}` : poly(p.face)} fillRule="evenodd" fill={`url(#${id('hatch')})`} />
                      <path className="tj-inset" d={poly(p.inset)} />
                      {p.hole ? <path className="tj-hole" d={poly(p.hole)} /> : <circle className="tj-hole" cx={layout.pts[i][0]} cy={layout.pts[i][1]} r={node.kind === 'sink' ? 4.5 : 3} />}
                      {node.kind === 'step' && (
                        <text className="tj-num" x={p.num[0]} y={p.num[1]}>
                          {partNo(i)}
                        </text>
                      )}
                    </g>
                  </g>
                );
              })}

              {layout.id === 'tall' && litEdges(layout)}
              <path className="tj-edge tj-axis" d={line(layout.axis)} />
              <path className="tj-loop" d={runD(layout.loop)} />
              <path className="tj-loop-lit" d={runD(layout.loop)} pathLength={1} data-on={loopLit ? '' : undefined} />
              <text
                className="tj-loop-label"
                x={layout.loopLabel.at[0]}
                y={layout.loopLabel.at[1]}
                textAnchor={layout.loopLabel.anchor}
                transform={`rotate(${layout.loopLabel.rotate} ${layout.loopLabel.at[0]} ${layout.loopLabel.at[1]})`}
              >
                {layout.loopLabel.text}
              </text>

              {JOURNEY.map((node, i) => {
                const c = layout.callouts[i];
                return (
                  <g
                    key={node.id}
                    className="tj-callout tj-follow"
                    style={offsets(layout.plates[i])}
                    data-kind={node.kind}
                    data-current={stop.node === i ? '' : undefined}
                    data-active={active === i ? '' : undefined}
                    data-refused={refused && i === REFUSER ? '' : undefined}
                  >
                    <circle cx={c.anchor[0]} cy={c.anchor[1]} r={1.8} />
                    <path d={line(c.path)} />
                    <text className="tj-label" x={c.text[0]} y={c.text[1]}>
                      {node.name}
                    </text>
                  </g>
                );
              })}

              {layout.id === 'wide' && (
                <line
                  className="tj-stem"
                  x1={layout.pts[active][0]}
                  x2={layout.pts[active][0]}
                  y1={layout.plates[active].bottom + 10}
                  y2={layout.h}
                />
              )}

              <text className="tj-verdict" data-verdict={verdict ?? undefined} x={layout.verdict[0]} y={layout.verdict[1]}>
                {verdict === 'passed' ? '✓ passed' : verdict === 'refused' ? '✕ refused' : ''}
              </text>

              <g
                className="tj-token"
                ref={(el) => {
                  tokens.current[layout.id] = el;
                }}
                transform={`translate(${layout.pts[0][0]} ${layout.pts[0][1]})`}
              >
                <g className="tj-follow" style={offsets(layout.plates[stop.node])}>
                  <circle r={24} fill={`url(#${id('glow')})`} />
                  <circle className="tj-token-ring" r={8} />
                  <path className="tj-token-cross" d="M-14 0H-9M9 0H14M0 -14V-9M0 9V14" />
                  <circle className="tj-token-core" r={3.6} />
                </g>
              </g>
            </svg>

            {JOURNEY.map((node, i) => {
              const h = layout.hits[i];
              return (
                <button
                  key={node.id}
                  type="button"
                  className="tj-hit"
                  style={{
                    left: `${(h.x / layout.w) * 100}%`,
                    top: `${(h.y / layout.h) * 100}%`,
                    width: `${(h.w / layout.w) * 100}%`,
                    height: `${(h.h / layout.h) * 100}%`,
                  }}
                  aria-label={hitLabel(node)}
                  aria-describedby={`tj-${uid}-card-${i}`}
                  aria-pressed={pinned === i}
                  onMouseEnter={() => setPeek(i)}
                  onMouseLeave={() => setPeek(null)}
                  onFocus={() => setPeek(i)}
                  onBlur={() => setPeek(null)}
                  onClick={() => setPinned(pinned === i ? null : i)}
                />
              );
            })}
          </div>
        );
      })}

      <ol className="tj-cards" style={{ '--x': WIDE.pts[active][0] / WIDE.w } as CSSProperties}>
        {JOURNEY.map((node, i) => (
          <li key={node.id} id={`tj-${uid}-card-${i}`} className="tj-card" data-kind={node.kind} data-on={active === i ? '' : undefined}>
            <p className="tj-card-head">
              <span className="tj-card-name">{cardName(node)}</span>
              <span className="tj-card-kind">{KIND_LABEL[node.kind]}</span>
            </p>
            <p className="tj-card-row">
              <span>{node.row}</span>
              {node.text}
            </p>
          </li>
        ))}
      </ol>

      <div className="tj-controls">
        <div className="tj-buttons">
          <button type="button" className="tj-btn" onClick={() => go(step - 1)} disabled={step === 0} aria-label="Step back">
            ←
          </button>
          <button type="button" className="tj-btn tj-btn-primary" onClick={() => go(step === LAST ? 0 : step + 1)}>
            {step === LAST ? 'Run it again' : 'Step'}
            <span aria-hidden>{step === LAST ? '↺' : '→'}</span>
          </button>
        </div>
        <p className="tj-say" aria-live="polite">
          <span className="tj-say-label">{stop.label}</span>
          <span className="tj-say-text">{stop.say}</span>
        </p>
        <div className="tj-pips" aria-hidden>
          {STOPS.map((s, i) => (
            <i key={i} data-on={i <= step ? '' : undefined} data-loop={s.via === 'loop' ? '' : undefined} />
          ))}
        </div>
      </div>
    </div>
  );
}
