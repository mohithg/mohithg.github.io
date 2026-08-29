/**
 * Frame geometry, in one place.
 *
 * The renderer needs to know how tall the content pane is so it can draw it.
 * The engine needs the same number to clamp scrolling against. Deriving that
 * twice is exactly how off-by-one scroll bugs appear, so it is derived once
 * here and both import it.
 *
 * Rows are allocated from the outside in. Chrome takes what it needs, in
 * priority order, and whatever survives is the body. Every step is guarded,
 * because 20x6 is a real viewport on a phone in landscape with the keyboard up.
 */

import type { EngineState, Viewport } from './types';

/** Below this width the sidebar is replaced by a horizontal nav strip. */
export const NARROW_AT = 72;
export const SIDEBAR_W = 22;
/**
 * Log height is focus dependent, which matters more than it sounds.
 *
 * While you are browsing with the sidebar the log is a footnote, so it stays
 * small and the content pane keeps the screen. The moment you focus the prompt
 * you are using this as a shell, and commands like neofetch, help and tree
 * print well past six lines. So the log expands to most of the frame and the
 * body shrinks. Tab or Esc back to the sidebar and it collapses again.
 */
export const LOG_MAX = 6;
/** Fraction of the available rows the log may claim while the prompt is focused. */
const LOG_SHARE_FOCUSED = 0.72;
/** The body never drops below this, so you always keep your bearings. */
const BODY_MIN = 3;

export type Geometry = {
  cols: number;
  rows: number;
  narrow: boolean;
  hasHeader: boolean;
  hasNav: boolean;
  hasStatus: boolean;
  hasPrompt: boolean;
  logRows: number;
  hasLogRule: boolean;
  /** Rows available to the sidebar and content pane. */
  bodyRows: number;
  sidebarW: number;
  /** Columns the content pane occupies, including gutter and scrollbar. */
  contentW: number;
  gutter: number;
  barW: number;
  /** Columns of actual text inside the content pane. */
  innerW: number;
};

export function geometry(state: EngineState, viewport: Viewport): Geometry {
  const cols = Math.max(1, viewport.cols | 0);
  const rows = Math.max(0, viewport.rows | 0);
  const narrow = cols < NARROW_AT;

  let avail = rows;
  const hasHeader = avail >= 1;
  if (hasHeader) avail -= 1;
  const hasPrompt = avail >= 1;
  if (hasPrompt) avail -= 1;
  const hasStatus = avail >= 1;
  if (hasStatus) avail -= 1;
  const hasNav = narrow && avail >= 1;
  if (hasNav) avail -= 1;

  // The log carries a rule of its own and must never starve the body outright.
  const cap =
    state.focus === 'prompt' ? Math.max(LOG_MAX, Math.floor(avail * LOG_SHARE_FOCUSED)) : LOG_MAX;
  const room = avail - BODY_MIN - 1;
  const logRows =
    state.log.length > 0 && avail >= BODY_MIN + 2
      ? Math.max(0, Math.min(cap, state.log.length, room))
      : 0;
  const hasLogRule = logRows > 0;
  const bodyRows = Math.max(0, avail - logRows - (hasLogRule ? 1 : 0));

  const sidebarW = narrow ? 0 : SIDEBAR_W;
  // One column of vertical rule between the sidebar and the pane.
  const contentW = narrow ? cols : Math.max(1, cols - SIDEBAR_W - 1);
  const gutter = contentW >= 4 ? 1 : 0;
  const barW = contentW >= 4 ? 1 : 0;
  const innerW = Math.max(1, contentW - gutter - barW);

  return {
    cols,
    rows,
    narrow,
    hasHeader,
    hasNav,
    hasStatus,
    hasPrompt,
    logRows,
    hasLogRule,
    bodyRows,
    sidebarW,
    contentW,
    gutter,
    barW,
    innerW,
  };
}
