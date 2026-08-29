import { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal as Xterm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

import { buildContent } from '../../terminal/content';
import { initialState, reduce, type EngineCtx, type HostAction } from '../../terminal/engine';
import { renderFrame } from '../../terminal/render';
import { createKeyStream } from '../../terminal/keys';
import { bootScript, farewell } from '../../terminal/boot';
import { renderBanner } from '../../terminal/banner';
import { effectById } from '../../terminal/effects';
import { themeByName } from '../../terminal/theme';
import {
  CLEAR,
  HIDE_CURSOR,
  HOME,
  RESET,
  SHOW_CURSOR,
  center,
  makeRng,
  moveTo,
  paint,
} from '../../terminal/ansi';
import type { EngineState, FsNode } from '../../terminal/types';

/** Sent verbatim into the engine when a mobile chip is tapped. */
const CHIPS: { label: string; data: string; wide?: boolean }[] = [
  { label: 'esc', data: '\x1b' },
  { label: 'tab', data: '\t' },
  { label: '↑', data: '\x1b[A' },
  { label: '↓', data: '\x1b[B' },
  { label: '←', data: '\x1b[D' },
  { label: '→', data: '\x1b[C' },
  { label: '/', data: '/' },
  { label: 'enter', data: '\r', wide: true },
];

const STORAGE_KEY = 'mohithg.terminal.visited';

export default function TerminalApp() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const writeRef = useRef<((data: string) => void) | null>(null);
  const [crt, setCrt] = useState(false);
  const [booted, setBooted] = useState(false);
  const [exited, setExited] = useState(false);

  const sendData = useCallback((data: string) => {
    writeRef.current?.(data);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    const timers: number[] = [];
    let raf = 0;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let firstVisit = true;
    try {
      firstVisit = window.localStorage.getItem(STORAGE_KEY) === null;
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Private mode or storage disabled. Treat every visit as the first.
    }

    // The clock lives out here, not in the engine.
    const d = new Date();
    const root: FsNode = buildContent(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    );
    let state: EngineState = initialState({
      now: Date.now(),
      firstVisit,
      reducedMotion: reduced,
    });

    const term = new Xterm({
      allowProposedApi: true,
      convertEol: false,
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: window.innerWidth < 640 ? 11 : 14, // replaced by fontPx() on the first fit
      letterSpacing: 0,
      lineHeight: 1.0,
      scrollback: 0,
      theme: {
        background: '#0A0A0F',
        foreground: '#F5F5F0',
        cursor: '#7C5CFF',
        selectionBackground: 'rgba(124,92,255,0.35)',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);

    /** Cell sizes per font setting: [phone, desktop]. */
    const FONT_PX: Record<string, [number, number]> = {
      small: [9, 12],
      normal: [11, 14],
      large: [14, 18],
    };
    const fontPx = (): number => {
      const [phone, desktop] = FONT_PX[state.font] ?? FONT_PX.normal;
      return window.innerWidth < 640 ? phone : desktop;
    };

    const ctx = (): EngineCtx => ({
      root,
      viewport: { cols: term.cols, rows: term.rows },
      theme: themeByName(state.themeName),
    });

    /* ---------------- painting ---------------- */

    let lastPaint = '';
    const paintFrame = () => {
      const frame = renderFrame(state, root, { cols: term.cols, rows: term.rows }, themeByName(state.themeName));
      const body = frame.lines.join('\r\n');
      const cursor = frame.cursor
        ? `${moveTo(frame.cursor.row, frame.cursor.col)}${SHOW_CURSOR}`
        : HIDE_CURSOR;
      // The caret position has to be part of the dedupe key. Pressing Left in
      // the prompt changes only frame.cursor, leaving the body byte-identical,
      // so keying on the body alone skipped the write and the caret sat still.
      const key = `${body}\u0000${cursor}`;
      if (key === lastPaint) return;
      lastPaint = key;
      term.write(`${HIDE_CURSOR}${HOME}${body}${RESET}${cursor}`);
    };

    const effectStart = { at: 0, frame: 0, id: '' as string | null };
    const rng = makeRng(0x5eed);

    const paintEffect = (now: number) => {
      const effect = effectById(state.effect);
      if (!effect) return;
      if (effectStart.id !== effect.id) {
        effectStart.id = effect.id;
        effectStart.at = now;
        effectStart.frame = 0;
        effect.reset?.({ cols: term.cols, rows: term.rows, rng });
      }
      const theme = themeByName(state.themeName);
      const lines = effect.render({
        cols: term.cols,
        rows: term.rows,
        t: (now - effectStart.at) / 1000,
        frame: effectStart.frame++,
        rng,
        theme,
      });
      // The last row carries the way out, so nobody gets stuck in a screensaver.
      const hint = center(
        paint(theme.dim, state.mode === 'screensaver' ? 'press any key' : 'any key to return'),
        term.cols,
      );
      const body = [...lines.slice(0, Math.max(0, term.rows - 1)), hint].join('\r\n');
      term.write(`${HIDE_CURSOR}${HOME}${body}${RESET}`);
      lastPaint = '';
    };

    /* ---------------- animation loop ---------------- */

    let lastEffectFrame = 0;
    const loop = () => {
      if (disposed) return;
      const now = Date.now();

      if (state.mode === 'effect' || state.mode === 'screensaver') {
        // The screensaver still needs ticks, because that is what rotates it.
        if (state.mode === 'screensaver') {
          state = reduce(state, { type: 'tick', now }, ctx()).state;
        }
        const effect = effectById(state.effect);
        const interval = 1000 / (effect?.fps ?? 30);
        if (now - lastEffectFrame >= interval) {
          lastEffectFrame = now;
          paintEffect(now);
        }
      } else if (state.mode === 'tui') {
        // No repaint here. Nothing on a tui frame is time-driven, so composing
        // one every animation frame just to throw it away burns a phone battery
        // for no pixels. Input and resize paint; this only watches for idle.
        const before = state.mode;
        state = reduce(state, { type: 'tick', now }, ctx()).state;
        if (state.mode !== before) {
          lastEffectFrame = 0;
          effectStart.id = '';
        }
      }
      raf = window.requestAnimationFrame(loop);
    };

    /* ---------------- host actions ---------------- */

    const perform = (action: HostAction) => {
      if (action.openUrl) window.open(action.openUrl, '_blank', 'noopener,noreferrer');
      if (action.copy) void navigator.clipboard?.writeText(action.copy).catch(() => {});
      if (action.crt !== undefined) setCrt(action.crt);
      if (action.bell) term.write('\x07');
      if (action.exit) {
        disposed = true;
        window.cancelAnimationFrame(raf);
        term.write(CLEAR + SHOW_CURSOR);
        for (const line of farewell(themeByName(state.themeName))) term.writeln(line);
        // The farewell offers R and Esc, so they have to actually do something.
        // onData is inert once disposed, so this listens at the document level.
        const afterExit = (e: KeyboardEvent) => {
          if (e.key === 'r' || e.key === 'R') {
            document.removeEventListener('keydown', afterExit);
            window.location.reload();
          } else if (e.key === 'Escape') {
            document.removeEventListener('keydown', afterExit);
            window.location.href = '/';
          }
        };
        document.addEventListener('keydown', afterExit);
        exitListener = afterExit;
        // Chips stop working once disposed, so give touch users real buttons.
        setExited(true);
      }
    };

    /* ---------------- boot ---------------- */

    const readKeys = createKeyStream();
    let exitListener: ((e: KeyboardEvent) => void) | null = null;
    let bootStarted = false;
    let skipRequested = false;
    let bootSkipped = false;
    const finishBoot = () => {
      if (bootSkipped) return;
      bootSkipped = true;
      for (const t of timers) window.clearTimeout(t);
      timers.length = 0;
      term.write(CLEAR);
      const next = reduce(state, { type: 'boot-done', now: Date.now() }, ctx());
      state = next.state;
      setBooted(true);
      paintFrame();
    };

    const runBoot = () => {
      bootStarted = true;
      if (reduced || skipRequested) {
        finishBoot();
        return;
      }
      const steps = bootScript({
        theme: themeByName(state.themeName),
        now: new Date(),
        firstVisit,
      });
      const bannerLines = renderBanner('MOHITH', {
        cols: term.cols,
        theme: themeByName(state.themeName),
      });

      let delay = 260;
      const at = (fn: () => void, ms: number) => {
        timers.push(window.setTimeout(fn, ms) as unknown as number);
      };

      term.write(CLEAR + HIDE_CURSOR);

      for (const step of steps) {
        if (step.typed) {
          const speed = step.speed ?? 40;
          for (let i = 0; i < step.text.length; i++) {
            const slice = step.text[i];
            at(() => term.write(slice), delay + i * speed);
          }
          delay += step.text.length * speed;
          at(() => term.write('\r\n'), delay);
        } else {
          const text = step.text;
          at(() => term.write(`${text}\r\n`), delay);
        }
        delay += step.pause;
      }

      // The banner paints line by line, the way a BBS drew itself over a modem.
      at(() => term.write('\r\n'), delay);
      delay += 120;
      for (const line of bannerLines) {
        const l = line;
        at(() => term.write(`${l}${RESET}\r\n`), delay);
        delay += 70;
      }
      at(finishBoot, delay + 520);
    };

    /* ---------------- wiring ---------------- */

    const onData = (data: string) => {
      if (disposed) return;
      if (!bootStarted) {
        // Boot has not been scheduled yet. Remember the impatience and let
        // runBoot honour it, rather than skipping a boot that does not exist.
        skipRequested = true;
        return;
      }
      if (!bootSkipped) {
        finishBoot();
        return;
      }
      const now = Date.now();
      const fontBefore = state.font;
      for (const key of readKeys(data)) {
        const next = reduce(state, { type: 'key', key, now }, ctx());
        state = next.state;
        perform(next.action);
        if (disposed) return;
      }
      if (fontBefore !== state.font) {
        onResize();
        return;
      }
      if (state.mode === 'tui') paintFrame();
    };

    writeRef.current = onData;
    term.onData(onData);

    const onResize = () => {
      if (disposed) return;
      // Font size drives the cell metrics, so it must change before the fit.
      // Fitting first sizes the grid for the outgoing font.
      const size = fontPx();
      if (term.options.fontSize !== size) term.options.fontSize = size;
      try {
        fit.fit();
      } catch {
        // xterm throws when the host has zero size, for example while hidden.
        return;
      }
      const next = reduce(state, { type: 'resize', viewport: { cols: term.cols, rows: term.rows }, now: Date.now() }, ctx());
      state = next.state;
      lastPaint = '';
      if (state.mode === 'tui') paintFrame();
    };

    const start = async () => {
      // xterm measures the font when it opens. Opening before Geist Mono has
      // loaded gives every cell the fallback's metrics and the box art tears.
      try {
        await document.fonts?.ready;
      } catch {
        // Font loading API unavailable. The fallback stack is still monospace.
      }
      if (disposed) return;
      term.open(host);
      try {
        const { WebglAddon } = await import('@xterm/addon-webgl');
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      } catch {
        // No WebGL. The DOM renderer is slower but correct.
      }
      onResize();
      term.focus();
      runBoot();
      raf = window.requestAnimationFrame(loop);
    };

    // The frame changes height on its own: the help line under it grows when
    // boot finishes, and a soft keyboard shrinks the page. Neither fires a
    // window resize event, so watch the element instead of the window.
    let refitQueued = 0;
    const queueRefit = () => {
      if (refitQueued) return;
      refitQueued = window.requestAnimationFrame(() => {
        refitQueued = 0;
        onResize();
      });
    };
    const observer = new ResizeObserver(queueRefit);
    if (host) observer.observe(host);

    // On phones the keyboard covers the bottom of the layout viewport, and the
    // page cannot scroll out from under it. Track the visual viewport so the
    // terminal sits above the keyboard rather than behind it.
    const vv = window.visualViewport;
    const onViewport = () => {
      if (!vv) return;
      document.documentElement.style.setProperty('--term-vh', `${vv.height}px`);
      queueRefit();
    };
    if (vv) {
      onViewport();
      vv.addEventListener('resize', onViewport);
      vv.addEventListener('scroll', onViewport);
    }

    void start();
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      for (const t of timers) window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
      observer.disconnect();
      if (refitQueued) window.cancelAnimationFrame(refitQueued);
      if (vv) {
        vv.removeEventListener('resize', onViewport);
        vv.removeEventListener('scroll', onViewport);
      }
      document.documentElement.style.removeProperty('--term-vh');
      if (exitListener) document.removeEventListener('keydown', exitListener);
      writeRef.current = null;
      term.dispose();
    };
  }, []);

  return (
    <div className="terminal-shell">
      <div
        className={`terminal-frame${crt ? ' crt' : ''}`}
        onTouchStart={() => {
          // Tapping the pane must raise the soft keyboard on mobile.
          const ta = hostRef.current?.querySelector('textarea');
          (ta as HTMLTextAreaElement | null)?.focus();
        }}
      >
        <div className="terminal-chrome" aria-hidden="true">
          <span className="dot dot-close" />
          <span className="dot dot-min" />
          <span className="dot dot-max" />
          <span className="chrome-title">mohith@mohithg.com: ~</span>
        </div>
        <div ref={hostRef} className="terminal-host" />
      </div>

      {exited ? (
        <div className="terminal-chips terminal-chips-exit" role="group" aria-label="Session ended">
          <button type="button" className="chip chip-wide" onClick={() => window.location.reload()}>
            reconnect
          </button>
          <a className="chip chip-wide" href="/">
            back to the site
          </a>
        </div>
      ) : (
        <div className="terminal-chips" role="group" aria-label="Terminal keys">
          {CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className={`chip${chip.wide ? ' chip-wide' : ''}`}
              onPointerDown={(e) => {
                e.preventDefault();
                sendData(chip.data);
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      <p className="terminal-help">
        {booted ? (
          <>
            arrows or <kbd>j</kbd>/<kbd>k</kbd> to move, <kbd>tab</kbd> to switch panes,{' '}
            <kbd>/</kbd> for the prompt. Try <code>help</code>, <code>neofetch</code>,{' '}
            <code>fire</code>, or <code>ask "why should I hire you"</code>.
          </>
        ) : (
          <>connecting, press any key to skip</>
        )}
      </p>
    </div>
  );
}
