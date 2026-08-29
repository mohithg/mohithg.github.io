/**
 * The host loop, shared by every non-browser front end.
 *
 * A session is just a duplex: something that can be written to, that reports a
 * size, and that emits input. The TTY runner and the SSH runner each adapt
 * their transport to this shape, so the engine only gets wired up once.
 */

import { initialState, reduce, type EngineCtx, type HostAction } from '../src/terminal/engine';
import { renderFrame } from '../src/terminal/render';
import { createKeyStream } from '../src/terminal/keys';
import { effectById } from '../src/terminal/effects';
import { themeByName } from '../src/terminal/theme';
import { farewell } from '../src/terminal/boot';
import {
  ALT_SCREEN_OFF,
  ALT_SCREEN_ON,
  CLEAR,
  HIDE_CURSOR,
  HOME,
  RESET,
  SHOW_CURSOR,
  center,
  makeRng,
  moveTo,
  paint,
} from '../src/terminal/ansi';
import type { EngineState, FsNode } from '../src/terminal/types';

export type Transport = {
  write: (data: string) => void;
  size: () => { cols: number; rows: number };
  onData: (fn: (data: string) => void) => void;
  onResize: (fn: () => void) => void;
  /** Called when the session is finished with the transport. */
  close: () => void;
};

export type Session = {
  /** Tear the session down without waiting for the user to type exit. */
  dispose: () => void;
};

export function startSession(root: FsNode, transport: Transport): Session {
  let state: EngineState = initialState({
    now: Date.now(),
    firstVisit: true,
    reducedMotion: false,
  });
  // A real TTY has no boot animation to skip; it goes straight in.
  state = { ...state, mode: 'tui' };

  const ctx = (): EngineCtx => ({
    root,
    viewport: transport.size(),
    theme: themeByName(state.themeName),
  });

  let lastPaint = '';
  let disposed = false;

  const paintFrame = (force = false) => {
    if (disposed) return;
    const { cols, rows } = transport.size();
    const frame = renderFrame(state, root, { cols, rows }, themeByName(state.themeName));
    const body = frame.lines.join('\r\n');
    const cursor = frame.cursor
      ? `${moveTo(frame.cursor.row, frame.cursor.col)}${SHOW_CURSOR}`
      : HIDE_CURSOR;
    // The caret has to be part of the dedupe key. Pressing Left in the prompt
    // changes only frame.cursor, leaving the body byte-identical, so keying on
    // the body alone skipped the write and the caret never moved.
    const key = `${body}\u0000${cursor}`;
    if (!force && key === lastPaint) return;
    lastPaint = key;
    transport.write(`${HIDE_CURSOR}${HOME}${body}${RESET}${cursor}`);
  };

  const rng = makeRng(0x5eed);
  const effectStart = { at: 0, frame: 0, id: '' as string | null };

  const paintEffect = () => {
    const effect = effectById(state.effect);
    if (!effect) return;
    const { cols, rows } = transport.size();
    const now = Date.now();
    if (effectStart.id !== effect.id) {
      effectStart.id = effect.id;
      effectStart.at = now;
      effectStart.frame = 0;
      effect.reset?.({ cols, rows, rng });
    }
    const theme = themeByName(state.themeName);
    const lines = effect.render({
      cols,
      rows,
      t: (now - effectStart.at) / 1000,
      frame: effectStart.frame++,
      rng,
      theme,
    });
    const hint = center(paint(theme.dim, 'any key to return'), cols);
    transport.write(
      `${HIDE_CURSOR}${HOME}${[...lines.slice(0, Math.max(0, rows - 1)), hint].join('\r\n')}${RESET}`,
    );
    lastPaint = '';
  };

  // One timer at a fixed tick; effects are throttled to their own fps inside it.
  let lastEffectFrame = 0;
  const timer = setInterval(() => {
    if (disposed) return;
    const now = Date.now();
    if (state.mode === 'effect' || state.mode === 'screensaver') {
      // Ticks keep flowing during the screensaver; that is what rotates it.
      if (state.mode === 'screensaver') {
        state = reduce(state, { type: 'tick', now }, ctx()).state;
      }
      const fps = effectById(state.effect)?.fps ?? 30;
      if (now - lastEffectFrame >= 1000 / fps) {
        lastEffectFrame = now;
        paintEffect();
      }
      return;
    }
    const before = state.mode;
    state = reduce(state, { type: 'tick', now }, ctx()).state;
    if (state.mode !== before) {
      lastEffectFrame = 0;
      effectStart.id = '';
    }
  }, 16);

  const dispose = (message = true) => {
    if (disposed) return;
    disposed = true;
    clearInterval(timer);
    if (message) {
      transport.write(`${CLEAR}${ALT_SCREEN_OFF}${SHOW_CURSOR}`);
      for (const line of farewell(themeByName(state.themeName))) {
        transport.write(`${line}\r\n`);
      }
    } else {
      transport.write(`${ALT_SCREEN_OFF}${SHOW_CURSOR}`);
    }
    transport.close();
  };

  const perform = (action: HostAction) => {
    if (action.bell) transport.write('\x07');
    if (action.openUrl) {
      // No browser here, so surface the URL instead of swallowing the action.
      state = {
        ...state,
        log: [...state.log, paint(themeByName(state.themeName).accent, action.openUrl)],
      };
    }
    if (action.exit) dispose();
  };

  const readKeys = createKeyStream();

  transport.onData((data) => {
    if (disposed) return;
    const now = Date.now();
    for (const key of readKeys(data)) {
      // Ctrl-D and Ctrl-C at the nav level leave, the way a shell would.
      if (key.ctrl && (key.ch === 'd' || (key.ch === 'c' && state.focus !== 'prompt'))) {
        dispose();
        return;
      }
      const next = reduce(state, { type: 'key', key, now }, ctx());
      state = next.state;
      perform(next.action);
      if (disposed) return;
    }
    if (state.mode === 'tui') paintFrame();
  });

  transport.onResize(() => {
    if (disposed) return;
    state = reduce(state, { type: 'resize', viewport: transport.size(), now: Date.now() }, ctx()).state;
    // Painting a tui frame over a running effect leaves it on screen until the
    // next effect tick, which at life's 12fps is most of a tenth of a second.
    if (state.mode === 'tui') paintFrame(true);
    else lastPaint = '';
  });

  transport.write(`${ALT_SCREEN_ON}${CLEAR}${HIDE_CURSOR}`);
  paintFrame(true);

  return { dispose: () => dispose(false) };
}
