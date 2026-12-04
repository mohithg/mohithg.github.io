import { useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { DIMENSIONS, type DimensionId, type LevelId } from '../../lib/ai-native/model';
import { nextMoves, type MoveLinks } from '../../lib/ai-native/moves';
import { QUESTIONS } from '../../lib/ai-native/questions';
import { scoreAnswers } from '../../lib/ai-native/score';
import { encodeShare } from '../../lib/ai-native/share';
import ResultView from './ResultView';
import './check.css';

interface Props {
  /** A live post per dimension, from liveMoveLinks() in the page's frontmatter. */
  links: MoveLinks;
}

type Phase =
  | { kind: 'question' }
  | { kind: 'flash'; choice: number }
  | { kind: 'typing'; from: DimensionId; to: DimensionId | 'result' }
  | { kind: 'result' };

const TOTAL = QUESTIONS.length;
const FLASH_MS = 200;
const TYPE_MS = 480; // the whole line, character by character
const HOLD_MS = 200; // after the line is typed, before the next question
const REDUCED_HOLD_MS = 450;

const KEYS = ['1', '2', '3', '4'] as const;
const IGNORED_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Escape']);

const dimIndex = (id: DimensionId) => DIMENSIONS.findIndex((d) => d.id === id);

function isEditable(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t.closest('[role="dialog"]')) return true;
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

export default function CheckApp({ links }: Props) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, LevelId>>({});
  const [phase, setPhase] = useState<Phase>({ kind: 'question' });
  const reduced = useReducedMotion() ?? false;

  const rootRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLHeadingElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyHeight = useRef(0); // the last question's height, held while the line types
  const timer = useRef<number | undefined>(undefined);
  const engaged = useRef(false); // focus follows the questions only once the visitor has started

  const q = QUESTIONS[index];
  const dimension = DIMENSIONS[dimIndex(q.dimension)];
  const stepInDim = QUESTIONS.slice(0, index + 1).filter((x) => x.dimension === q.dimension).length;
  const chosen = answers[q.id];
  const chosenIndex = chosen === undefined ? -1 : q.answers.findIndex((a) => a.level === chosen);

  const clearTimer = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => clearTimer, []);

  function advance(from: number) {
    const cur = QUESTIONS[from];
    const nxt = QUESTIONS[from + 1];
    if (!nxt) setPhase({ kind: 'typing', from: cur.dimension, to: 'result' });
    else if (nxt.dimension !== cur.dimension) setPhase({ kind: 'typing', from: cur.dimension, to: nxt.dimension });
    else {
      setIndex(from + 1);
      setPhase({ kind: 'question' });
    }
  }

  function choose(k: number) {
    if (phase.kind !== 'question') return;
    const answer = q.answers[k];
    if (!answer) return;
    engaged.current = true;
    setAnswers((a) => ({ ...a, [q.id]: answer.level }));
    clearTimer();
    if (reduced) {
      advance(index);
      return;
    }
    setPhase({ kind: 'flash', choice: k });
    const from = index;
    timer.current = window.setTimeout(() => advance(from), FLASH_MS);
  }

  function back() {
    if (phase.kind !== 'question' || index === 0) return;
    engaged.current = true;
    setIndex(index - 1);
  }

  function finishTyping() {
    if (phase.kind !== 'typing') return;
    clearTimer();
    if (phase.to === 'result') setPhase({ kind: 'result' });
    else {
      setIndex((i) => i + 1);
      setPhase({ kind: 'question' });
    }
  }

  function restart() {
    clearTimer();
    engaged.current = true;
    setAnswers({});
    setIndex(0);
    setPhase({ kind: 'question' });
    rootRef.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  }

  // The latest handlers, for the one window listener.
  const api = useRef({ choose, back, finishTyping, phase });
  api.current = { choose, back, finishTyping, phase };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (isEditable(e.target)) return;
      const { phase: p } = api.current;
      if (p.kind === 'typing') {
        if (IGNORED_KEYS.has(e.key)) return;
        e.preventDefault();
        api.current.finishTyping();
        return;
      }
      if (p.kind !== 'question') return;
      const k = KEYS.indexOf(e.key as (typeof KEYS)[number]);
      if (k >= 0) {
        e.preventDefault();
        api.current.choose(k);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        api.current.back();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The typed line runs on its own clock and hands over when it is done.
  useEffect(() => {
    if (phase.kind !== 'typing') return;
    timer.current = window.setTimeout(() => api.current.finishTyping(), reduced ? REDUCED_HOLD_MS : TYPE_MS + HOLD_MS);
    return clearTimer;
  }, [phase, reduced]);

  // Hold the frame at the last question's height while the line types, so it does not jump.
  useLayoutEffect(() => {
    if (phase.kind !== 'typing' && bodyRef.current) bodyHeight.current = bodyRef.current.offsetHeight;
  });

  // Each new question takes focus at its prompt, so a screen reader reads it.
  useLayoutEffect(() => {
    if (phase.kind === 'question' && engaged.current) promptRef.current?.focus({ preventScroll: true });
  }, [index, phase.kind]);

  // Up and down move between the four answers; Enter or Space answers.
  function onOptionKey(e: ReactKeyboardEvent<HTMLButtonElement>, k: number) {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Home' ? -k : e.key === 'End' ? 3 - k : 0;
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    optionRefs.current[(k + step + 4) % 4]?.focus();
  }

  if (phase.kind === 'result') {
    const result = scoreAnswers(answers, QUESTIONS);
    const moves = nextMoves(result, links);
    const shareUrl = `${window.location.origin}/ai-native/l${result.overall}#${encodeShare(result.dims)}`;
    return (
      <div ref={rootRef} className="ck-app ck-app-result">
        <div className="ck-frame">
          <Chrome title="ai-native check · result" count="12/12" />
          <div className="ck-body" style={{ padding: 'clamp(1.25rem, 3vw, 2.5rem)' }}>
            <ResultView result={result} moves={moves} shareUrl={shareUrl} onRestart={restart} focusOnMount />
          </div>
        </div>
      </div>
    );
  }

  const position = phase.kind === 'typing' ? index + 1 : index;
  const counter = `${String(Math.min(position + 1, TOTAL)).padStart(2, '0')}/${TOTAL}`;
  const locked = phase.kind === 'flash';
  const tabStop = chosenIndex >= 0 ? chosenIndex : 0;
  const promptId = `ck-prompt-${q.id}`;

  return (
    <div ref={rootRef} className="ck-app">
      <div className="ck-frame">
        <Chrome title="ai-native check" count={counter} />
        <div
          ref={bodyRef}
          className="ck-body"
          style={phase.kind === 'typing' && bodyHeight.current ? { minHeight: bodyHeight.current } : undefined}
          onClick={phase.kind === 'typing' ? finishTyping : undefined}
        >
          {phase.kind === 'typing' ? (
            <TypedLog from={phase.from} to={phase.to} reduced={reduced} />
          ) : (
            <div className="ck-q" key={q.id}>
              <p className="ck-cmd">
                <span>
                  <span className="ck-cmd-dollar">$</span> <span className="ck-cmd-dim">{q.dimension}</span>
                </span>
                <span className="ck-cmd-step">
                  {stepInDim}/2 · question {index + 1} of {TOTAL}
                </span>
              </p>
              <p className="ck-comment"># {dimension.blurb}</p>

              <h2 id={promptId} ref={promptRef} tabIndex={-1} className="ck-prompt">
                {q.prompt}
              </h2>

              <div
                className="ck-options"
                role="radiogroup"
                aria-labelledby={promptId}
                {...(locked ? { 'data-locked': '' } : {})}
              >
                {q.answers.map((a, k) => {
                  const flashing = phase.kind === 'flash' && phase.choice === k;
                  return (
                    <button
                      key={k}
                      ref={(el) => {
                        optionRefs.current[k] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={chosenIndex === k}
                      aria-keyshortcuts={KEYS[k]}
                      tabIndex={k === tabStop ? 0 : -1}
                      className="ck-opt"
                      onClick={() => choose(k)}
                      onKeyDown={(e) => onOptionKey(e, k)}
                      {...(flashing ? { 'data-flash': '' } : {})}
                    >
                      <span className="ck-key">[{k + 1}]</span>
                      <span>{a.text}</span>
                      <span className="ck-mark" aria-hidden="true">
                        ✓
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="ck-foot">
            <div className="ck-hints">
              <button type="button" className="ck-back" onClick={back} disabled={index === 0 || phase.kind !== 'question'}>
                <span aria-hidden="true">←</span> back
              </button>
              <span className="ck-hints-keys" aria-hidden="true">
                <kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>←</kbd> back
              </span>
            </div>
            <Progress position={position} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Chrome({ title, count }: { title: string; count: string }) {
  return (
    <div className="ck-chrome" aria-hidden="true">
      <span className="ck-dot" />
      <span className="ck-dot" />
      <span className="ck-dot" />
      <span className="ck-chrome-title">{title}</span>
      <span className="ck-chrome-count">{count}</span>
    </div>
  );
}

/** Twelve cells in six pairs, one pair per dimension. */
function Progress({ position }: { position: number }) {
  return (
    <div
      className="ck-progress"
      role="progressbar"
      aria-label="Questions answered"
      aria-valuemin={0}
      aria-valuemax={TOTAL}
      aria-valuenow={position}
      aria-valuetext={`${position} of ${TOTAL} answered`}
    >
      {DIMENSIONS.map((d, g) => (
        <span key={d.id} className="ck-progress-group" title={d.id}>
          {[0, 1].map((j) => {
            const i = g * 2 + j;
            const state = i < position ? 'done' : i === position ? 'now' : 'todo';
            return <span key={j} className="ck-cell" data-state={state} />;
          })}
        </span>
      ))}
    </div>
  );
}

/** `$ gates ✓ → parallelism`, typed out, under the dimensions already done. */
function TypedLog({ from, to, reduced }: { from: DimensionId; to: DimensionId | 'result'; reduced: boolean }) {
  const segments: { text: string; cls: string }[] = [
    { text: '$ ', cls: 'ck-cmd-dollar' },
    { text: from, cls: 'ck-cmd-dim' },
    { text: ' ✓', cls: 'ck-ok' },
    { text: ' → ', cls: 'ck-arrow' },
    { text: to, cls: 'ck-next' },
  ];
  const full = segments.reduce((n, s) => n + [...s.text].length, 0);
  const [shown, setShown] = useState(reduced ? full : 0);

  useEffect(() => {
    if (reduced) {
      setShown(full);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const n = Math.min(full, Math.ceil(((now - start) / TYPE_MS) * full));
      setShown(n);
      if (n < full) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, full]);

  const done = DIMENSIONS.slice(0, dimIndex(from)).map((d) => d.id);
  let left = shown;

  return (
    <div className="ck-log">
      <p className="sr-only" role="status">
        {from} done. {to === 'result' ? 'Scoring your result.' : `Next: ${to}.`}
      </p>
      {done.map((d) => (
        <p key={d} className="ck-log-done" aria-hidden="true">
          $ {d} <span className="ck-ok">✓</span>
        </p>
      ))}
      <p aria-hidden="true" className={shown < full || !reduced ? 'ck-caret' : undefined}>
        {segments.map((s, i) => {
          const chars = [...s.text];
          const take = Math.max(0, Math.min(chars.length, left));
          left -= take;
          return take ? (
            <span key={i} className={s.cls}>
              {chars.slice(0, take).join('')}
            </span>
          ) : null;
        })}
      </p>
      <p className="ck-skip" aria-hidden="true">
        any key or tap skips
      </p>
    </div>
  );
}
