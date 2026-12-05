import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { animate, useReducedMotion } from 'motion/react';

// One ticket through the company's own process, drawn in the level system's
// language: a mint token for the ticket, glyph steps inside a band, one refusal loop. The first
// frame is plain server HTML; the island adds stepping and the cards.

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

const GLYPH_PATH: Record<Glyph, string> = {
  ring: 'M-11 0a11 11 0 1 0 22 0a11 11 0 1 0 -22 0Z',
  diamond: 'M0 -13L13 0L0 13L-13 0Z',
  hex: 'M0 -12.5L10.8 -6.25L10.8 6.25L0 12.5L-10.8 6.25L-10.8 -6.25Z',
  square: 'M-10 -10H10V10H-10Z',
  tri: 'M0 -13L11.5 7H-11.5Z',
  pent: 'M0 -12.5L11.9 -3.9L7.3 10.1H-7.3L-11.9 -3.9Z',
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

type Pt = readonly [number, number];
type Bez = readonly [Pt, Pt, Pt, Pt];
type Side = 'below' | 'right';

interface Layout {
  id: 'wide' | 'tall';
  w: number;
  h: number;
  pts: readonly Pt[];
  side: Side;
  edges: readonly Bez[];
  loop: Bez;
  loopLabel: { at: Pt; anchor: 'middle' | 'end'; text: string; rotate?: number };
  verdict: { at: Pt; anchor: 'start' | 'middle' };
  band: { x: number; y: number; w: number; h: number };
  bandLabel: { at: Pt; anchor: 'start' | 'middle'; rotate?: number };
}

const WIDE_GATE_Y = [182, 168, 184, 170, 180, 168];
const widePts: Pt[] = [[84, 176], ...WIDE_GATE_Y.map((y, i): Pt => [222 + i * 136, y]), [1036, 176]];
const WIDE: Layout = {
  id: 'wide',
  w: 1120,
  h: 286,
  pts: widePts,
  side: 'below',
  edges: widePts.slice(0, -1).map((a, i) => {
    const b = widePts[i + 1];
    const k = (b[0] - a[0]) * 0.45;
    return [a, [a[0] + k, a[1]], [b[0] - k, b[1]], b];
  }),
  loop: [widePts[REFUSER], [widePts[REFUSER][0] - 10, 30], [widePts[0][0] + 16, 30], widePts[0]],
  loopLabel: { at: [290, 52], anchor: 'middle', text: 'your CI says no: sent back' },
  verdict: { at: [widePts[REFUSER][0], widePts[REFUSER][1] + 66], anchor: 'middle' },
  band: { x: 158, y: 126, w: 808, h: 104 },
  bandLabel: { at: [690, 114], anchor: 'start' },
};

const X = 210;
const tallPts: Pt[] = [[X, 40], ...[112, 168, 224, 280, 336, 392].map((y): Pt => [X, y]), [X, 468]];
const TALL: Layout = {
  id: 'tall',
  w: 360,
  h: 512,
  pts: tallPts,
  side: 'right',
  edges: tallPts.slice(0, -1).map((a, i) => {
    const b = tallPts[i + 1];
    const third = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return [a, third(1 / 3), third(2 / 3), b];
  }),
  loop: [tallPts[REFUSER], [40, tallPts[REFUSER][1]], [40, tallPts[0][1]], tallPts[0]],
  loopLabel: { at: [64, 132], anchor: 'middle', text: 'sent back', rotate: -90 },
  verdict: { at: [X + 28, tallPts[REFUSER][1] + 24], anchor: 'start' },
  band: { x: X - 50, y: 78, w: 100, h: 350 },
  bandLabel: { at: [346, 253], anchor: 'middle', rotate: 90 },
};
const LAYOUTS = [WIDE, TALL] as const;

const bezD = ([a, b, c, d]: Bez) => `M${a[0]} ${a[1]}C${b[0]} ${b[1]} ${c[0]} ${c[1]} ${d[0]} ${d[1]}`;
function bezAt([a, b, c, d]: Bez, t: number): [number, number] {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  return [w0 * a[0] + w1 * b[0] + w2 * c[0] + w3 * d[0], w0 * a[1] + w1 * b[1] + w2 * c[1] + w3 * d[1]];
}
const segmentsOf = (layout: Layout, via: Via): readonly Bez[] => (via === 'loop' ? [layout.loop] : via.map((i) => layout.edges[i]));
/** A point `t` of the way along a run of segments, each given an equal share of the time. */
function runAt(segs: readonly Bez[], t: number): [number, number] {
  const n = segs.length;
  const k = Math.min(n - 1, Math.floor(t * n));
  return bezAt(segs[k], t * n - k);
}

// Deterministic dust, so the server and the client draw the same field.
function dust(seed: number, n: number, w: number, h: number) {
  let s = seed;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const tints = ['#00E5A0', '#7C5CFF', '#FF5C8A'];
  return Array.from({ length: n }, () => ({
    x: Math.round(rnd() * w),
    y: Math.round(rnd() * h),
    r: Math.round((0.6 + rnd() * 1.1) * 10) / 10,
    o: Math.round((0.12 + rnd() * 0.3) * 100) / 100,
    c: tints[Math.floor(rnd() * 3)],
  }));
}
const DUST = { wide: dust(7, 46, WIDE.w, WIDE.h), tall: dust(11, 30, TALL.w, TALL.h) };

const TINT: Record<Kind, 'paper' | 'pink' | 'mint'> = { source: 'paper', step: 'pink', sink: 'mint' };
const KIND_LABEL: Record<Kind, string> = { source: 'start', step: 'your process', sink: 'your team' };
const cardName = (n: JourneyNode) => n.name;
const hitLabel = (n: JourneyNode) => `${n.name}: what happens here`;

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
    const runs = via === 'loop' ? 1.4 : via.length;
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
  const inside = step === 1 || step === REFUSED_AT || step === THROUGH;
  const active = peek ?? pinned ?? stop.node;
  const verdict = step >= THROUGH ? 'passed' : step >= REFUSED_AT ? 'refused' : null;

  return (
    <div className="tj" onKeyDown={onKeyDown} data-step={step}>
      <div className="tj-bar">
        <span className="tj-bar-title">one ticket through your process</span>
        <span className="tj-bar-hint" aria-hidden>
          <kbd>←</kbd>
          <kbd>→</kbd> step · hover or tap a step
        </span>
      </div>

      {LAYOUTS.map((layout) => (
        <div key={layout.id} className={`tj-map tj-map-${layout.id}`} style={{ aspectRatio: `${layout.w} / ${layout.h}` }}>
          <svg viewBox={`0 0 ${layout.w} ${layout.h}`} aria-hidden focusable="false">
            <defs>
              {(['paper', 'pink', 'mint'] as const).map((tint) => (
                <radialGradient key={tint} id={`tj-${uid}-${layout.id}-${tint}`}>
                  <stop offset="0" stopColor={`var(--tj-${tint})`} stopOpacity="0.85" />
                  <stop offset="0.2" stopColor={`var(--tj-${tint})`} stopOpacity="0.4" />
                  <stop offset="0.55" stopColor={`var(--tj-${tint})`} stopOpacity="0.1" />
                  <stop offset="1" stopColor={`var(--tj-${tint})`} stopOpacity="0" />
                </radialGradient>
              ))}
              <pattern
                id={`tj-${uid}-${layout.id}-hatch`}
                width="7"
                height="7"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line x1="0" y1="0" x2="0" y2="7" className="tj-hatch" />
              </pattern>
            </defs>

            <g className="tj-field">
              <ellipse cx={layout.w / 2} cy={layout.h / 2} rx={layout.w * 0.47} ry={layout.h * 0.46} />
              <ellipse cx={layout.w / 2} cy={layout.h / 2} rx={layout.w * 0.3} ry={layout.h * 0.28} />
              {DUST[layout.id].map((d, i) => (
                <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={d.c} opacity={d.o} />
              ))}
            </g>

            <g className="tj-band" data-on={inside ? '' : undefined}>
              <rect className="tj-band-body" x={layout.band.x} y={layout.band.y} width={layout.band.w} height={layout.band.h} rx={50} />
              <rect
                x={layout.band.x}
                y={layout.band.y}
                width={layout.band.w}
                height={layout.band.h}
                rx={50}
                fill={`url(#tj-${uid}-${layout.id}-hatch)`}
              />
              <rect className="tj-band-edge" x={layout.band.x} y={layout.band.y} width={layout.band.w} height={layout.band.h} rx={50} />
              <text
                className="tj-band-label"
                x={layout.bandLabel.at[0]}
                y={layout.bandLabel.at[1]}
                textAnchor={layout.bandLabel.anchor}
                transform={
                  layout.bandLabel.rotate
                    ? `rotate(${layout.bandLabel.rotate} ${layout.bandLabel.at[0]} ${layout.bandLabel.at[1]})`
                    : undefined
                }
              >
                {layout.id === 'wide' ? 'your process · as it is today' : 'your process'}
              </text>
            </g>

            <path className="tj-loop" d={bezD(layout.loop)} />
            <path className="tj-loop-lit" d={bezD(layout.loop)} pathLength={1} data-on={loopLit ? '' : undefined} />
            <text
              className="tj-loop-label"
              x={layout.loopLabel.at[0]}
              y={layout.loopLabel.at[1]}
              textAnchor={layout.loopLabel.anchor}
              transform={layout.loopLabel.rotate ? `rotate(${layout.loopLabel.rotate} ${layout.loopLabel.at[0]} ${layout.loopLabel.at[1]})` : undefined}
            >
              {layout.loopLabel.text}
            </text>

            {layout.edges.map((edge, i) => (
              <g key={i}>
                <path className="tj-edge" d={bezD(edge)} />
                <path className="tj-edge-lit" d={bezD(edge)} pathLength={1} data-on={edgeLit(i) ? '' : undefined} />
              </g>
            ))}

            {JOURNEY.map((node, i) => {
              const [x, y] = layout.pts[i];
              const tint = TINT[node.kind];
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
                  transform={`translate(${x} ${y})`}
                >
                  <circle className="tj-halo" r={34} fill={`url(#tj-${uid}-${layout.id}-${tint})`} />
                  <circle className="tj-pulse" r={19} />
                  {node.glyph ? (
                    <>
                      <path className="tj-ring" d={GLYPH_PATH[node.glyph]} />
                      <circle className="tj-dot" r={2.6} />
                    </>
                  ) : (
                    <>
                      <ellipse className="tj-orbit" rx={21} ry={10} />
                      <circle className="tj-dot" r={6} />
                    </>
                  )}
                  <text
                    className="tj-label"
                    x={layout.side === 'right' ? 28 : 0}
                    y={layout.side === 'below' ? 46 : 4}
                    textAnchor={layout.side === 'right' ? 'start' : 'middle'}
                  >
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
                y1={layout.pts[active][1] + (verdict && active === REFUSER ? 74 : 56)}
                y2={layout.h}
              />
            )}

            <text
              className="tj-verdict"
              data-verdict={verdict ?? undefined}
              x={layout.verdict.at[0]}
              y={layout.verdict.at[1]}
              textAnchor={layout.verdict.anchor}
            >
              {verdict === 'passed' ? '✓ passed' : verdict === 'refused' ? '✕ refused' : ''}
            </text>

            <g
              className="tj-token"
              ref={(el) => {
                tokens.current[layout.id] = el;
              }}
              transform={`translate(${layout.pts[0][0]} ${layout.pts[0][1]})`}
            >
              <circle r={26} fill={`url(#tj-${uid}-${layout.id}-mint)`} />
              <circle className="tj-token-ring" r={9} />
              <circle className="tj-token-core" r={4.2} />
            </g>
          </svg>

          {JOURNEY.map((node, i) => {
            const [x, y] = layout.pts[i];
            return (
              <button
                key={node.id}
                type="button"
                className="tj-hit"
                style={{ left: `${(x / layout.w) * 100}%`, top: `${(y / layout.h) * 100}%` }}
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
      ))}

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
