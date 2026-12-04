import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { LEVELS } from '../../lib/ai-native/model';
import { levelAt } from './ladder-progress';
import LevelSystem from './LevelSystem';

interface Props {
  /** The six panels, rendered by the page as static HTML. Each carries data-ladder-panel. */
  children?: ReactNode;
}

/** How long the scene stalls at a wall before the next level's element appears. */
const HOLD_MS = 600;
/** How long the "broken through" flash stays after the stall. */
const BREAK_MS = 900;
type Wall = { level: number; phase: 'hold' | 'break' } | null;

// A sticky level system that follows the scroll through six panels. The
// panels are the page's own HTML; this island only owns the scene. Without
// JavaScript or under reduced motion the stage is hidden by CSS and every
// panel shows its own static poster instead.
export default function ScrollLadder({ children }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tops = useRef<number[]>([]);
  const margin = useRef(0);
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(0);
  const [wall, setWall] = useState<Wall>(null);

  // Where each panel starts, and the line under the header where a panel counts as "reached".
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const panels = [...root.querySelectorAll<HTMLElement>('[data-ladder-panel]')];
      tops.current = panels.map((p) => p.getBoundingClientRect().top + window.scrollY);
      margin.current = panels[0] ? parseFloat(getComputedStyle(panels[0]).scrollMarginTop) || 0 : 0;
    };
    measure();
    // The body too: anything that changes height above the ladder moves every panel.
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    ro.observe(document.body);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // The driver: ease the shown level toward the scroll target, and stall at
  // every wall for HOLD_MS before letting the next level in.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reduced !== false) return;
    root.setAttribute('data-live', '');
    let raf = 0;
    let running = false;
    let last = 0;
    let value = levelAt(window.scrollY + margin.current + 1, tops.current);
    let holdUntil = 0;
    let heldAt = -1;
    let breakTimer = 0;
    setShown(value);

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Read the scroll position here, against the latest measurements, so a
      // re-measure after a layout shift takes effect on the next frame.
      const goal = levelAt(window.scrollY + margin.current + 1, tops.current);
      if (Math.abs(goal - value) > 1.3) {
        // An anchor jump: land on the level, no stalls on the way.
        value = goal;
        holdUntil = 0;
        heldAt = -1;
      } else if (now >= holdUntil) {
        const k = Math.round(value);
        const resting = Math.abs(value - k) < 0.004;
        if (holdUntil > 0) {
          holdUntil = 0;
          setWall({ level: k, phase: 'break' });
          window.clearTimeout(breakTimer);
          breakTimer = window.setTimeout(() => setWall(null), BREAK_MS);
        }
        if (resting && k < LEVELS.length - 1 && goal > k + 0.004 && heldAt !== k) {
          heldAt = k;
          holdUntil = now + HOLD_MS;
          window.clearTimeout(breakTimer);
          setWall({ level: k, phase: 'hold' });
        } else {
          value += (goal - value) * (1 - Math.exp(-dt * 9));
          if (Math.abs(goal - value) < 0.002) value = goal;
          if (heldAt >= 0 && goal <= heldAt + 0.0005 && value <= heldAt + 0.004) heldAt = -1;
        }
      }
      setShown((cur) => (Math.abs(cur - value) > 0.0008 ? value : cur));
      if (running) raf = requestAnimationFrame(tick);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !running) {
          running = true;
          last = performance.now();
          raf = requestAnimationFrame(tick);
        } else if (!entry.isIntersecting && running) {
          running = false;
          cancelAnimationFrame(raf);
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(root);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(breakTimer);
      io.disconnect();
      root.removeAttribute('data-live');
      setWall(null);
    };
  }, [reduced]);

  // Mark the panel the scene is on, so the others can dim.
  const active = Math.round(shown);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>('[data-ladder-panel]').forEach((p, i) => {
      if (i === active) p.setAttribute('data-active', '');
      else p.removeAttribute('data-active');
    });
  }, [active]);

  const level = LEVELS[active];
  const walled = wall ? LEVELS[wall.level] : null;

  return (
    <div ref={rootRef} className="lad">
      <div className="lad-stage">
        <div className="lad-frame" data-wall={wall?.phase}>
          <div className="lad-scene">
            <LevelSystem progress={shown} variant="hero" />
          </div>
          <p className="lad-now" aria-hidden>
            <span>L{level.id}</span>
            {level.name}
          </p>
          <p className="lad-wall" aria-hidden>
            {walled && (
              <>
                <span>
                  wall · L{walled.id} → L{walled.id + 1}
                </span>
                <strong>{walled.wall}</strong>
              </>
            )}
          </p>
          <nav className="lad-rail" aria-label="Jump to a level" style={{ '--p': shown / (LEVELS.length - 1) } as CSSProperties}>
            {LEVELS.map((l) => (
              <a key={l.id} href={`#l${l.id}`} data-on={l.id <= active ? '' : undefined} aria-current={l.id === active ? 'step' : undefined}>
                <i aria-hidden />
                <span>L{l.id}</span>
                <span className="lad-sr"> {l.name}</span>
              </a>
            ))}
          </nav>
        </div>
      </div>
      <div className="lad-panels">{children}</div>
    </div>
  );
}
