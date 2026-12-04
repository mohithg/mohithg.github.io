import { useReducedMotion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { DIMENSIONS, LEVELS, type DimensionId } from '../../lib/ai-native/model';
import type { Move } from '../../lib/ai-native/moves';
import type { Result } from '../../lib/ai-native/score';
import { SITE } from '../../lib/site';
import Fingerprint from './Fingerprint';
import LevelSystem from './LevelSystem';
import './check.css';

export interface ResultViewProps {
  result: Result;
  moves: Move[];
  /** The link to copy. Null hides the copy button, as on a page that already is the share link. */
  shareUrl: string | null;
  /** Shows a "start again" button. */
  onRestart?: () => void;
  /** Move focus to the level heading once it renders. */
  focusOnMount?: boolean;
  /** A result someone else shared: copy is third person. */
  shared?: boolean;
}

/** Why the weakest dimension holds the level down. */
const CAP_WHY: Record<DimensionId, string> = {
  knowledge: "Agents can't follow rules nobody wrote down.",
  gates: "You can't run a fleet without gates.",
  parallelism: 'One agent at a time puts a ceiling on everything else.',
  autonomy: "Agents that wait for a person to restart them don't scale.",
  reach: 'While agents only touch code, the rest of the company sets the pace.',
  control: "You can't hand more work to agents you can't bound.",
};

// Reveal order: level, fingerprint, bars, moves, buttons. About 2.2 s in all.
const STAGE_AT = [40, 380, 760, 1500, 1900] as const;
const DONE = STAGE_AT.length;

const MOVES_TITLE = ['Your next move', 'Your next two moves', 'Your next three moves'] as const;
const MOVES_TITLE_SHARED = ['Their next move', 'Their next two moves', 'Their next three moves'] as const;

const fmt = (n: number) => n.toFixed(1);

export default function ResultView({ result, moves, shareUrl, onRestart, focusOnMount = false, shared = false }: ResultViewProps) {
  const { overall, dims, cappedBy } = result;
  const level = LEVELS[overall];
  const next = overall < 5 ? LEVELS[overall + 1] : null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shareRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState(0);
  const [status, setStatus] = useState('');
  const [showField, setShowField] = useState(false);
  const uid = useId();
  const reduced = useReducedMotion() ?? false;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  // Moves only for dimensions with room to grow; at 5.0 everywhere, the hold-the-line moves.
  const allFive = DIMENSIONS.every((d) => dims[d.id] >= 5);
  const shownMoves = allFive ? moves : moves.filter((m) => dims[m.dimension] < 5);
  const movesTitle = allFive ? 'Holding L5' : (shared ? MOVES_TITLE_SHARED : MOVES_TITLE)[Math.max(0, Math.min(shownMoves.length, 3) - 1)];

  // Reduced motion: everything is there on the first paint.
  useLayoutEffect(() => {
    if (reducedRef.current) {
      setStage(DONE);
      return;
    }
    const timers = STAGE_AT.map((ms, i) => window.setTimeout(() => setStage((s) => Math.max(s, i + 1)), ms));
    return () => timers.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!focusOnMount) return;
    const h = headingRef.current;
    if (!h) return;
    h.focus({ preventScroll: true });
    h.closest('[data-result-root]')?.scrollIntoView({ block: 'start', behavior: reducedRef.current ? 'auto' : 'smooth' });
  }, [focusOnMount]);

  useEffect(() => {
    if (showField) shareRef.current?.select();
  }, [showField]);

  const on = (n: number) => (stage >= n ? { 'data-on': '' } : {});

  // Clear the live region first, so a second copy is announced again.
  const statusTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(statusTimer.current), []);
  function announce(text: string) {
    setStatus('');
    window.clearTimeout(statusTimer.current);
    statusTimer.current = window.setTimeout(() => setStatus(text), 60);
  }

  async function copy() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShowField(false);
      announce('Link copied.');
    } catch {
      setShowField(true);
      announce('Copy the link below.');
    }
  }

  function ask() {
    if (!next) return;
    const prompt = `How do I get from L${overall} to L${next.id}?`;
    // The chat hydrates late: leave the prompt where it can pick it up if the event is missed.
    (window as unknown as { __pendingChat?: string }).__pendingChat = prompt;
    document.dispatchEvent(new CustomEvent('open-chat', { detail: { prompt } }));
  }

  const subject = encodeURIComponent(`AI-native: we're at L${overall}`);
  const mailto = `mailto:${SITE.email}?subject=${subject}`;
  const headingId = `rv-h-${uid.replace(/:/g, '')}`;

  return (
    <div className="rv" data-result-root>
      <div className="rv-top">
        <div>
          <div className="rv-in" {...on(1)}>
            <p className="rv-eyebrow">{shared ? 'They are at' : 'You are at'}</p>
            <h2 id={headingId} ref={headingRef} tabIndex={-1} className="rv-heading">
              <span className="rv-heading-level">L{overall}</span>
              <span className="rv-heading-sep"> · </span>
              {level.name}
            </h2>
            <p className="rv-line">{level.line}</p>
            {cappedBy && (
              <p className="rv-cap">
                <span aria-hidden="true" style={{ color: 'var(--color-pink)' }}>
                  !
                </span>
                <span>
                  {shared ? 'Their' : 'Your'} {DIMENSIONS.find((d) => d.id === cappedBy)?.name} score caps {shared ? 'them' : 'you'} at L{overall}.{' '}
                  <span className="rv-cap-why">{CAP_WHY[cappedBy]}</span>
                </span>
              </p>
            )}
          </div>

          <div className="rv-in" style={{ marginTop: '2.2rem' }} {...on(3)}>
            <h3 className="rv-section-title">Where each dimension stands</h3>
            <ul className="rv-bars" {...on(3)}>
              {DIMENSIONS.map((d, i) => {
                const v = dims[d.id];
                const cap = d.id === cappedBy;
                return (
                  <li key={d.id} className="rv-bar" {...(cap ? { 'data-cap': '' } : {})}>
                    <span className="rv-bar-name">{d.id}</span>
                    <span className="rv-track" aria-hidden="true">
                      <span
                        className="rv-fill"
                        style={{ ['--v' as string]: String(v / 5), transitionDelay: `${i * 70}ms` }}
                      />
                    </span>
                    <span className="rv-bar-val">
                      {fmt(v)}
                      <span className="sr-only"> of 5</span>
                    </span>
                    {cap ? <span className="rv-bar-note">{shared ? '← caps them' : '← caps you'}</span> : <span aria-hidden="true" />}
                  </li>
                );
              })}
            </ul>
            <div className="rv-scale" aria-hidden="true" style={{ marginTop: '0.35rem' }}>
              <span />
              <span className="rv-scale-ticks">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <span key={n}>L{n}</span>
                ))}
              </span>
              <span />
              <span />
            </div>
          </div>
        </div>

        <div className="rv-stage">
          <div className="rv-backdrop" aria-hidden="true" {...on(2)}>
            <LevelSystem progress={overall} variant="result" dims={dims} />
          </div>
          <div className="rv-fp">{stage >= 2 && <Fingerprint dims={dims} animate size={340} />}</div>
        </div>
      </div>

      <section className="rv-in" style={{ marginTop: '2.75rem' }} aria-labelledby={`${headingId}-moves`} {...on(4)}>
        <h3 id={`${headingId}-moves`} className="rv-section-title">
          {movesTitle}
        </h3>
        <ol className="rv-moves">
          {shownMoves.map((m, i) => {
            const dim = DIMENSIONS.find((d) => d.id === m.dimension);
            const body = (
              <>
                <span className="rv-move-head">
                  <span>
                    <span className="rv-move-n">0{i + 1}</span> {dim?.name}
                  </span>
                  <span>{fmt(dims[m.dimension])}</span>
                </span>
                <span className="rv-move-text">{m.text}</span>
                {m.href && (
                  <span className="rv-move-href">
                    <span aria-hidden="true">→ </span>
                    Read the story behind it
                  </span>
                )}
              </>
            );
            return (
              <li key={m.dimension}>
                {m.href ? (
                  <a className="rv-move" href={m.href}>
                    {body}
                  </a>
                ) : (
                  <div className="rv-move">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="rv-in" style={{ marginTop: '2.25rem' }} {...on(5)}>
        <div className="rv-actions">
          {shareUrl && (
            <button type="button" className="rv-btn rv-btn-primary" onClick={copy}>
              Copy share link
            </button>
          )}
          {next && (
            <button type="button" className="rv-btn" onClick={ask}>
              <span aria-hidden="true" style={{ color: 'var(--color-violet-soft)' }}>
                ✦
              </span>
              Ask me how to reach L{next.id}
            </button>
          )}
          <a className="rv-btn" href="/ai-native">
            See all six levels
          </a>
          {onRestart && (
            <button type="button" className="rv-btn rv-btn-ghost" onClick={onRestart}>
              ↺ Start again
            </button>
          )}
        </div>
        <p className="rv-status" role="status" aria-live="polite" style={{ marginTop: '0.6rem' }}>
          {status}
        </p>
        {showField && shareUrl && (
          <label className="rv-share-field">
            Share link
            <input ref={shareRef} readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} />
          </label>
        )}

        <div className="rv-cta" style={{ marginTop: '1.75rem' }}>
          <p className="rv-eyebrow">/ talk to me</p>
          <p className="rv-cta-title" style={{ marginTop: '0.6rem' }}>
            {next
              ? `Want to get your team to L${next.id}? I've done it. Let's talk.`
              : "Already at L5? Then we should compare notes. Let's talk."}
          </p>
          <p className="rv-cta-body">
            I'm looking for a full-time role making engineering AI-native: founding engineer, first AI engineer, head of AI or
            platform engineering, or staff+ owning developer productivity.
          </p>
          <p className="rv-cta-aside">I also take a few advisory engagements.</p>
          <div style={{ marginTop: '1.2rem' }}>
            <a className="rv-btn rv-btn-primary" href={mailto}>
              Email me
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
