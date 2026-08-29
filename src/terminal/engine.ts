/**
 * The state machine.
 *
 * Pure: events in, new state plus a small list of side effects out. The host
 * (xterm.js in the browser, a raw TTY under node) is responsible for actually
 * opening a URL or writing to the clipboard. Keeping that split is what lets
 * the same engine run in three places and stay snapshot-testable.
 */

import type { CommandOutput, EngineState, FsNode, Theme, Viewport } from './types';
import type { Key } from './keys';
import { dirOf, listDir, parentPath, resolvePath } from './fs';
import { geometry } from './layout';
import { paneHeight } from './render';
import { completeInput, runCommand } from './commands';
import { DEFAULT_THEME } from './theme';

/** Idle time before the screensaver takes over. */
export const IDLE_MS = 60_000;
/** Lines of scrollback kept. The renderer only ever shows the tail. */
const LOG_LIMIT = 300;

/** Effects the screensaver rotates through, in order. */
const SCREENSAVER_ROTATION = ['matrix', 'plasma', 'stars', 'fire', 'tunnel'] as const;

export type EngineEvent =
  | { type: 'key'; key: Key; now: number }
  | { type: 'resize'; viewport: Viewport; now: number }
  | { type: 'tick'; now: number }
  | { type: 'boot-done'; now: number };

/** Side effects the host performs. The engine never does these itself. */
export type HostAction = {
  openUrl?: string;
  copy?: string;
  exit?: boolean;
  /** The browser host toggles a CSS filter when this changes. */
  crt?: boolean;
  bell?: boolean;
};

export type EngineCtx = {
  root: FsNode;
  viewport: Viewport;
  theme: Theme;
};

export function initialState(opts: {
  now: number;
  firstVisit: boolean;
  reducedMotion: boolean;
  themeName?: string;
}): EngineState {
  return {
    mode: 'boot',
    focus: 'nav',
    cwd: '/',
    open: '/README.md',
    navIndex: 0,
    contentScroll: 0,
    input: '',
    cursor: 0,
    history: [],
    historyIndex: -1,
    log: [],
    effect: null,
    crt: false,
    font: 'normal',
    themeName: opts.themeName ?? DEFAULT_THEME,
    reducedMotion: opts.reducedMotion,
    lastInputAt: opts.now,
    preScreensaver: null,
  };
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function entries(state: EngineState, root: FsNode): FsNode[] {
  return listDir(resolvePath(root, state.cwd));
}

/**
 * Furthest the content pane can scroll. Measured through render.paneHeight so
 * this can never disagree with what is actually drawn.
 */
function maxScroll(state: EngineState, ctx: EngineCtx): number {
  const g = geometry(state, ctx.viewport);
  return Math.max(0, paneHeight(state, ctx.root, g.innerW, ctx.theme) - g.bodyRows);
}

function pushLog(state: EngineState, lines: string[]): string[] {
  if (lines.length === 0) return state.log;
  const next = [...state.log, ...lines];
  return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next;
}

/** Merge a CommandOutput into state, returning the state and host actions. */
export function applyCommandOutput(
  state: EngineState,
  out: CommandOutput,
  ctx: EngineCtx,
): { state: EngineState; action: HostAction } {
  let next: EngineState = { ...state };
  const action: HostAction = {};

  if (out.clear) next.log = [];
  if (out.lines?.length) next.log = pushLog(next, out.lines);

  if (out.navigate) {
    const node = resolvePath(ctx.root, out.navigate);
    if (node) {
      if (node.kind === 'dir') {
        next.cwd = node.path;
        next.open = null;
        next.navIndex = 0;
      } else {
        next.cwd = dirOf(ctx.root, parentPath(node.path));
        next.open = node.path;
        const siblings = listDir(resolvePath(ctx.root, next.cwd));
        next.navIndex = Math.max(0, siblings.findIndex((c) => c.path === node.path));
      }
      next.contentScroll = 0;
    }
  }

  if (out.effect !== undefined) {
    next.effect = out.effect;
    next.mode = out.effect ? 'effect' : 'tui';
  }

  if (out.patch) next = { ...next, ...out.patch };

  if (out.openUrl) action.openUrl = out.openUrl;
  if (out.copy) action.copy = out.copy;
  if (out.exit) action.exit = true;
  if (out.patch && 'crt' in out.patch) action.crt = next.crt;

  return { state: next, action };
}

/* ------------------------------------------------------------------ *
 * Reducer
 * ------------------------------------------------------------------ */

export function reduce(
  state: EngineState,
  event: EngineEvent,
  ctx: EngineCtx,
): { state: EngineState; action: HostAction } {
  switch (event.type) {
    case 'boot-done':
      return {
        state: { ...state, mode: 'tui', lastInputAt: event.now },
        action: {},
      };

    case 'resize': {
      const next = { ...state };
      next.contentScroll = clamp(next.contentScroll, 0, maxScroll(next, { ...ctx, viewport: event.viewport }));
      return { state: next, action: {} };
    }

    case 'tick': {
      // Screensaver ticks matter as much as tui ticks: this is what advances the
      // rotation. Excluding 'screensaver' here is what previously pinned a long
      // idle to whichever effect started first.
      if ((state.mode !== 'tui' && state.mode !== 'screensaver') || state.reducedMotion) {
        return { state, action: {} };
      }
      if (event.now - state.lastInputAt < IDLE_MS) return { state, action: {} };
      // Deterministic rotation so a long idle cycles the set rather than
      // sitting on one effect forever.
      const slot = Math.floor((event.now - state.lastInputAt) / IDLE_MS) - 1;
      const pick = SCREENSAVER_ROTATION[slot % SCREENSAVER_ROTATION.length];
      if (state.effect === pick && state.mode === 'screensaver') return { state, action: {} };
      return {
        state: {
          ...state,
          mode: 'screensaver',
          effect: pick,
          // Captured once, on the way in. Later rotations must not overwrite it
          // or waking up would restore the previous screensaver.
          preScreensaver: state.preScreensaver ?? { mode: state.mode, effect: state.effect },
        },
        action: {},
      };
    }

    case 'key':
      return onKey(state, event.key, event.now, ctx);
  }
}

function onKey(
  state: EngineState,
  key: Key,
  now: number,
  ctx: EngineCtx,
): { state: EngineState; action: HostAction } {
  const touched: EngineState = { ...state, lastInputAt: now };

  // The screensaver restores exactly what it interrupted.
  if (touched.mode === 'screensaver') {
    const prev = touched.preScreensaver ?? { mode: 'tui' as const, effect: null };
    return {
      state: { ...touched, mode: prev.mode, effect: prev.effect, preScreensaver: null },
      action: {},
    };
  }

  // Boot is skippable by any key.
  if (touched.mode === 'boot') {
    return { state: { ...touched, mode: 'tui' }, action: {} };
  }

  // A running effect swallows the first key, which stops it.
  if (touched.mode === 'effect') {
    return { state: { ...touched, mode: 'tui', effect: null }, action: {} };
  }

  // Global bindings, live in every focus.
  if (key.ctrl && key.ch === 'l') {
    const cleared: EngineState = { ...touched, log: [] };
    // The body grows when the log goes, so the scroll ceiling drops with it.
    return {
      state: { ...cleared, contentScroll: clamp(cleared.contentScroll, 0, maxScroll(cleared, ctx)) },
      action: {},
    };
  }
  if (key.ctrl && key.ch === 'c' && touched.focus === 'prompt') {
    return { state: { ...touched, input: '', cursor: 0, historyIndex: -1 }, action: {} };
  }

  switch (touched.focus) {
    case 'nav':
      return navKey(touched, key, ctx);
    case 'content':
      return contentKey(touched, key, ctx);
    case 'prompt':
      return promptKey(touched, key, now, ctx);
  }
}

function openNode(state: EngineState, node: FsNode, ctx: EngineCtx): EngineState {
  if (node.kind === 'dir') {
    return { ...state, cwd: node.path, open: null, navIndex: 0, contentScroll: 0 };
  }
  return { ...state, open: node.path, focus: 'content', contentScroll: 0 };
}

function navKey(state: EngineState, key: Key, ctx: EngineCtx): { state: EngineState; action: HostAction } {
  const list = entries(state, ctx.root);
  const last = Math.max(0, list.length - 1);

  switch (key.name) {
    case 'up':
      return { state: { ...state, navIndex: clamp(state.navIndex - 1, 0, last) }, action: {} };
    case 'down':
      return { state: { ...state, navIndex: clamp(state.navIndex + 1, 0, last) }, action: {} };
    case 'home':
      return { state: { ...state, navIndex: 0 }, action: {} };
    case 'end':
      return { state: { ...state, navIndex: last }, action: {} };
    case 'enter':
    case 'right': {
      const node = list[state.navIndex];
      if (!node) return { state, action: {} };
      if (node.kind === 'link' && node.href) {
        return { state, action: { openUrl: node.href } };
      }
      return { state: openNode(state, node, ctx), action: {} };
    }
    case 'left':
    case 'esc': {
      if (state.open) return { state: { ...state, open: null, contentScroll: 0 }, action: {} };
      if (state.cwd === '/') return { state, action: {} };
      const parent = parentPath(state.cwd);
      const siblings = listDir(resolvePath(ctx.root, parent));
      const idx = Math.max(0, siblings.findIndex((c) => c.path === state.cwd));
      return {
        state: { ...state, cwd: parent, navIndex: idx, open: null, contentScroll: 0 },
        action: {},
      };
    }
    case 'tab':
      return { state: { ...state, focus: 'content' }, action: {} };
    case 'char': {
      if (key.ctrl || key.alt) return { state, action: {} };
      if (key.ch === '/') return { state: { ...state, focus: 'prompt' }, action: {} };
      if (key.ch === 'j') return { state: { ...state, navIndex: clamp(state.navIndex + 1, 0, last) }, action: {} };
      if (key.ch === 'k') return { state: { ...state, navIndex: clamp(state.navIndex - 1, 0, last) }, action: {} };
      if (key.ch === 'q') return { state, action: { exit: true } };
      // Any other printable starts typing a command, which is what a shell
      // user expects and saves a keystroke.
      if (key.ch && key.ch >= ' ') {
        return { state: { ...state, focus: 'prompt', input: key.ch, cursor: 1 }, action: {} };
      }
      return { state, action: {} };
    }
    default:
      return { state, action: {} };
  }
}

function contentKey(state: EngineState, key: Key, ctx: EngineCtx): { state: EngineState; action: HostAction } {
  const g = geometry(state, ctx.viewport);
  const max = maxScroll(state, ctx);
  const by = (n: number) => ({
    state: { ...state, contentScroll: clamp(state.contentScroll + n, 0, max) },
    action: {},
  });

  switch (key.name) {
    case 'up':
      return by(-1);
    case 'down':
      return by(1);
    case 'pageup':
      return by(-g.bodyRows);
    case 'pagedown':
      return by(g.bodyRows);
    case 'home':
      return { state: { ...state, contentScroll: 0 }, action: {} };
    case 'end':
      return { state: { ...state, contentScroll: max }, action: {} };
    case 'tab':
      return { state: { ...state, focus: 'prompt' }, action: {} };
    case 'left':
    case 'esc':
      return { state: { ...state, focus: 'nav' }, action: {} };
    case 'enter': {
      const node = state.open ? resolvePath(ctx.root, state.open) : null;
      if (node?.href) return { state, action: { openUrl: node.href } };
      return { state, action: {} };
    }
    case 'char':
      // Control bytes arrive as their letter, so without this guard Ctrl+G and
      // Ctrl+K would scroll the document.
      if (key.ctrl || key.alt) return { state, action: {} };
      if (key.ch === '/') return { state: { ...state, focus: 'prompt' }, action: {} };
      if (key.ch === 'j') return by(1);
      if (key.ch === 'k') return by(-1);
      if (key.ch === 'g') return { state: { ...state, contentScroll: 0 }, action: {} };
      if (key.ch === 'G') return { state: { ...state, contentScroll: max }, action: {} };
      return { state, action: {} };
    default:
      return { state, action: {} };
  }
}

function promptKey(
  state: EngineState,
  key: Key,
  now: number,
  ctx: EngineCtx,
): { state: EngineState; action: HostAction } {
  const insert = (ch: string): EngineState => ({
    ...state,
    input: state.input.slice(0, state.cursor) + ch + state.input.slice(state.cursor),
    cursor: state.cursor + ch.length,
    historyIndex: -1,
  });

  switch (key.name) {
    case 'char': {
      if (!key.ch) return { state, action: {} };
      if (key.ctrl) {
        if (key.ch === 'a') return { state: { ...state, cursor: 0 }, action: {} };
        if (key.ch === 'e') return { state: { ...state, cursor: state.input.length }, action: {} };
        if (key.ch === 'u') return { state: { ...state, input: state.input.slice(state.cursor), cursor: 0 }, action: {} };
        if (key.ch === 'k') return { state: { ...state, input: state.input.slice(0, state.cursor) }, action: {} };
        if (key.ch === 'w') {
          const head = state.input.slice(0, state.cursor).replace(/\S+\s*$/, '');
          return { state: { ...state, input: head + state.input.slice(state.cursor), cursor: head.length }, action: {} };
        }
        return { state, action: {} };
      }
      if (key.alt) return { state, action: {} };
      return { state: insert(key.ch), action: {} };
    }

    case 'backspace': {
      if (state.cursor === 0) return { state, action: {} };
      // Step a whole codepoint. Stepping one UTF-16 unit splits an emoji into a
      // lone surrogate, which the soft keyboard makes easy to hit.
      const before = state.input.slice(0, state.cursor);
      const removed = [...before].pop() ?? '';
      return {
        state: {
          ...state,
          input: before.slice(0, before.length - removed.length) + state.input.slice(state.cursor),
          cursor: state.cursor - removed.length,
        },
        action: {},
      };
    }

    case 'delete':
      return {
        state: { ...state, input: state.input.slice(0, state.cursor) + state.input.slice(state.cursor + 1) },
        action: {},
      };

    case 'left':
      return { state: { ...state, cursor: clamp(state.cursor - 1, 0, state.input.length) }, action: {} };
    case 'right':
      return { state: { ...state, cursor: clamp(state.cursor + 1, 0, state.input.length) }, action: {} };
    case 'home':
      return { state: { ...state, cursor: 0 }, action: {} };
    case 'end':
      return { state: { ...state, cursor: state.input.length }, action: {} };

    case 'up': {
      if (state.history.length === 0) return { state, action: {} };
      const idx = state.historyIndex === -1 ? state.history.length - 1 : Math.max(0, state.historyIndex - 1);
      const value = state.history[idx] ?? '';
      return { state: { ...state, historyIndex: idx, input: value, cursor: value.length }, action: {} };
    }
    case 'down': {
      if (state.historyIndex === -1) return { state, action: {} };
      const idx = state.historyIndex + 1;
      if (idx >= state.history.length) {
        return { state: { ...state, historyIndex: -1, input: '', cursor: 0 }, action: {} };
      }
      const value = state.history[idx] ?? '';
      return { state: { ...state, historyIndex: idx, input: value, cursor: value.length }, action: {} };
    }

    case 'tab': {
      const { completions, replacement } = completeInput(state.input, {
        state,
        root: ctx.root,
        viewport: ctx.viewport,
        theme: ctx.theme,
        now,
      });
      if (replacement !== null) {
        return { state: { ...state, input: replacement, cursor: replacement.length }, action: {} };
      }
      if (completions.length > 1) {
        return { state: { ...state, log: pushLog(state, [completions.join('  ')]) }, action: {} };
      }
      return { state, action: { bell: true } };
    }

    case 'esc':
      return { state: { ...state, focus: 'nav' }, action: {} };

    case 'enter': {
      const raw = state.input.trim();
      if (raw === '') return { state, action: {} };
      const echoed: EngineState = {
        ...state,
        input: '',
        cursor: 0,
        historyIndex: -1,
        history: [...state.history.filter((h) => h !== raw), raw],
      };
      const out = runCommand(raw, {
        state: echoed,
        root: ctx.root,
        viewport: ctx.viewport,
        theme: ctx.theme,
        now,
      });
      return applyCommandOutput(echoed, out, ctx);
    }

    default:
      return { state, action: {} };
  }
}
