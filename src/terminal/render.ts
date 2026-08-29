/**
 * The frame compositor.
 *
 * renderFrame is the only place that knows where things sit on screen. It takes
 * engine state and a viewport and returns exactly viewport.rows lines, each
 * exactly viewport.cols visible columns wide. Nothing here reads the clock, the
 * DOM or a random number, so a frame is a pure function of its inputs and can be
 * snapshot-tested character for character.
 *
 * Two invariants worth stating loudly, because every helper below depends on
 * them: widths are measured with ansi.width (escape sequences are zero-width, so
 * String.length lies), and solid fills are background-coloured spaces rather
 * than block glyphs, which keeps them seamless in any font.
 */

import {
  BOX,
  RESET,
  bgHex,
  bgRgb,
  bold,
  dim,
  exact,
  fgHex,
  hexToRgb,
  italic,
  padEnd,
  paint,
  truncate,
  underline,
  width,
  wrap,
} from './ansi';
import { displayPath, listDir, resolvePath } from './fs';
import { SIDEBAR_W, geometry } from './layout';
import { bars, colorPen, plainPen, timeline } from './chart';
import type { Block, Body, EngineState, Focus, Frame, FsNode, Theme, Tone, Viewport } from './types';

/* ------------------------------------------------------------------ *
 * Layout constants
 * ------------------------------------------------------------------ */

/* NARROW_AT, SIDEBAR_W and the log allocation live in ./layout so the engine
 * clamps scrolling against exactly the geometry drawn here. */

/** Sidebar names are padded to this in the directory index. */
const INDEX_NAME_W = 20;
/** Key column of a kv block, per the block spec. */
const KV_W = 14;

const SITE = 'mohithg.com';

const MARK_SEL = '▸ '; // small right-pointing triangle
const MARK_OFF = '  ';
const MARK_H2 = '▸ ';
const MARK_LI = '• ';
const MARK_LINK = ' ↗'; // north-east arrow, marks a link node
const MARK_QUOTE = `${BOX.v} `;
const DOT = '·';

/**
 * Clamp, hardened against a non-finite index arriving from state. A NaN would
 * otherwise flow into an array index or a repeat count and either blank the
 * frame or throw, and the caller has no way to see where it came from.
 */
const clamp = (n: number, lo: number, hi: number): number => {
  const v = Number.isFinite(n) ? Math.trunc(n) : lo;
  return v < lo ? lo : v > hi ? hi : v;
};

/**
 * ansi.wrap cannot make progress at a single column when the next character is
 * full width: nothing fits, so its hard-split slices nothing off and the loop
 * spins. Two columns is the narrowest width every codepoint fits in, so measure
 * there and let exact() make the final cut. Both the themed and the plain path
 * go through here, so line counts still agree.
 */
const wrapAt = (text: string, w: number): string[] => wrap(text, Math.max(2, w));

/**
 * Flatten anything that would move the cursor by itself. One stray newline in a
 * command's output desyncs every row below it, and the damage shows up far from
 * the line that caused it.
 */
const oneLine = (s: string): string => s.replace(/[\n\r\t\v\f\b]/g, ' ');

/* ------------------------------------------------------------------ *
 * Small painters
 * ------------------------------------------------------------------ */

/** A full-width horizontal rule. */
function rule(w: number, hex: string): string {
  return w <= 0 ? '' : `${fgHex(hex)}${BOX.h.repeat(w)}${RESET}`;
}

/** A run of background-coloured spaces. Never a block glyph. See ansi.ts. */
function fillCells(w: number, hex: string): string {
  return w <= 0 ? '' : `${bgHex(hex)}${' '.repeat(w)}${RESET}`;
}

/**
 * Plain text starting at visible column `from`, `w` columns wide.
 *
 * Columns, not code units: slicing a string by index would cut a surrogate pair
 * in half and shift every column after it. A wide glyph straddling either edge
 * becomes spaces for exactly the half that is visible.
 */
function sliceCols(s: string, from: number, w: number): string {
  if (w <= 0) return '';
  const end = from + w;
  let col = 0;
  let out = '';
  for (const ch of s) {
    const cw = width(ch);
    if (col + cw <= from) {
      col += cw;
      continue;
    }
    if (col >= end) break;
    const visible = Math.min(col + cw, end) - Math.max(col, from);
    out += visible === cw ? ch : ' '.repeat(Math.max(0, visible));
    col += cw;
  }
  return out;
}

/**
 * A filled strip with three slots. Left anchors, right anchors, middle floats in
 * whatever gap is left. Segments must not contain RESET or they would punch a
 * hole in the fill; use paint/dim/bold, which restore attributes selectively.
 */
function barLine(w: number, bgc: string, left: string, mid: string, right: string): string {
  if (w <= 0) return '';
  let l = left;
  let m = mid;
  let r = right;

  // Drop the optional slots before letting anything truncate.
  if (width(l) + width(m) + width(r) > w) r = '';
  if (width(l) + width(m) > w) m = '';

  const gap = Math.max(0, w - width(l) - width(r));
  const padL = Math.max(0, Math.floor((gap - width(m)) / 2));
  const padR = Math.max(0, gap - width(m) - padL);
  const body = `${bgHex(bgc)}${l}${' '.repeat(padL)}${m}${' '.repeat(padR)}${r}`;
  return `${exact(body, w)}${RESET}`;
}

/** Nudge a colour towards white. Used for the lifted code background. */
function lift(hex: string, amount: number): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  const m = (c: number): number => Math.round(c + (255 - c) * amount);
  return [m(r), m(g), m(b)];
}

/** Colour a filesystem node by kind. */
function kindColour(node: FsNode, theme: Theme): string {
  if (node.kind === 'dir') return theme.accent;
  if (node.kind === 'link') return theme.accent3;
  return theme.fg;
}

/** The label a node wears in listings: directories get a slash, links an arrow. */
function nodeLabel(node: FsNode): string {
  if (node.kind === 'dir') return `${node.name}/`;
  if (node.kind === 'link') return `${node.name}${MARK_LINK}`;
  return node.name;
}

/* ------------------------------------------------------------------ *
 * Blocks
 * ------------------------------------------------------------------ */

/**
 * One block to raw lines, not yet padded to width.
 *
 * A null theme means plain text with zero escape sequences. Both modes walk the
 * identical branches so the line count is the same either way, which is what
 * lets bodyHeight measure with the cheap plain path and still be exact.
 */
function renderBlock(b: Block, w: number, theme: Theme | null): string[] {
  const c = (hex: string, s: string): string => (theme ? paint(hex, s) : s);
  const bd = (s: string): string => (theme ? bold(s) : s);
  const dm = (s: string): string => (theme ? dim(s) : s);
  const it = (s: string): string => (theme ? italic(s) : s);
  const t = theme;

  switch (b.t) {
    case 'h': {
      if (b.level === 1) {
        const lines = wrapAt(b.text, w).map((l) => bd(c(t ? t.accent : '', l)));
        return [...lines, t ? rule(w, t.border) : BOX.h.repeat(Math.max(0, w))];
      }
      if (b.level === 2) {
        const inner = Math.max(1, w - width(MARK_H2));
        return wrapAt(b.text, inner).map((l, i) =>
          i === 0
            ? `${c(t ? t.accent2 : '', MARK_H2)}${bd(c(t ? t.accent2 : '', l))}`
            : `${' '.repeat(width(MARK_H2))}${bd(c(t ? t.accent2 : '', l))}`,
        );
      }
      return wrapAt(b.text, w).map((l) => bd(c(t ? t.fg : '', l)));
    }

    case 'p':
      return wrapAt(b.text, w).map((l) => c(t ? t.fg : '', l));

    case 'li': {
      // Hanging indent so continuation lines sit under the text, not the bullet.
      const ind = width(MARK_LI);
      const inner = Math.max(1, w - ind);
      return wrapAt(b.text, inner).map((l, i) =>
        i === 0
          ? `${c(t ? t.accent2 : '', MARK_LI)}${c(t ? t.fg : '', l)}`
          : `${' '.repeat(ind)}${c(t ? t.fg : '', l)}`,
      );
    }

    case 'kv': {
      // Narrow columns cannot carry a key gutter, so stack instead of squeezing.
      if (w < KV_W + 8) {
        const key = c(t ? t.muted : '', truncate(b.k, w, ''));
        const val = wrapAt(b.v, w).map((l) => c(t ? t.fg : '', l));
        return [key, ...val];
      }
      const inner = w - KV_W;
      const val = wrapAt(b.v, inner);
      const key = padEnd(truncate(b.k, KV_W - 1, ''), KV_W);
      const head = `${c(t ? t.muted : '', key)}${c(t ? t.fg : '', val[0] ?? '')}`;
      const rest = val.slice(1).map((l) => `${' '.repeat(KV_W)}${c(t ? t.fg : '', l)}`);
      return [head, ...rest];
    }

    case 'metric':
      return [`${bd(c(t ? t.accent2 : '', b.value))} ${dm(c(t ? t.dim : '', b.label))}`];

    case 'tags': {
      // Greedy pack of "#tag" tokens; the hash carries its own colour.
      const out: string[] = [];
      let line = '';
      let lw = 0;
      for (const item of b.items) {
        const tw = width(`#${item}`);
        const tok = `${c(t ? t.muted : '', '#')}${c(t ? t.fg : '', item)}`;
        if (lw > 0 && lw + 1 + tw > w) {
          out.push(line);
          line = tok;
          lw = tw;
          continue;
        }
        line = lw === 0 ? tok : `${line} ${tok}`;
        lw = lw === 0 ? tw : lw + 1 + tw;
      }
      if (line !== '') out.push(line);
      return out.length > 0 ? out : [''];
    }

    case 'link': {
      // Drop the href when the label already says the same thing, so a link
      // block does not print "mohithg.com https://mohithg.com".
      const bare = b.href.replace(/^https?:\/\//, '').replace(/^mailto:/, '').replace(/\/$/, '');
      if (bare.toLowerCase() === b.label.toLowerCase()) {
        return [t ? underline(paint(t.accent, b.label)) : b.label];
      }
      const fits = width(`${b.label} ${b.href}`) <= w;
      const label = t ? underline(paint(t.accent, b.label)) : b.label;
      const href = t ? dim(paint(t.muted, truncate(b.href, w, ''))) : b.href;
      if (fits) return [`${label} ${href}`];
      const ind = Math.min(2, Math.max(0, w - 1));
      const wrapped = t
        ? dim(paint(t.muted, truncate(b.href, Math.max(1, w - ind), '')))
        : truncate(b.href, Math.max(1, w - ind), '');
      return [label, `${' '.repeat(ind)}${wrapped}`];
    }

    case 'code': {
      const ind = Math.min(2, Math.max(0, w - 1));
      const inner = Math.max(1, w - ind);
      const [r, g, bl] = t ? lift(t.bg, 0.08) : [0, 0, 0];
      return b.text.split('\n').map((raw) => {
        const line = padEnd(truncate(oneLine(raw), inner, ''), inner);
        if (!t) return `${' '.repeat(ind)}${line}`;
        return `${' '.repeat(ind)}${bgRgb(r, g, bl)}${fgHex(t.fg)}${line}`;
      });
    }

    case 'quote': {
      const ind = width(MARK_QUOTE);
      const inner = Math.max(1, w - ind);
      return wrapAt(b.text, inner).map(
        (l) => `${c(t ? t.border : '', MARK_QUOTE)}${dm(it(c(t ? t.dim : '', l)))}`,
      );
    }

    case 'rule':
      return [t ? rule(w, t.border) : BOX.h.repeat(Math.max(0, w))];

    case 'blank':
      return [''];

    case 'timeline': {
      if (b.spans.length === 0) return [''];
      const pen = t ? colorPen() : plainPen();
      // The chart needs a "today" to bound the axis, and the spans already
      // carry absolute end dates, so the latest of them is exactly that.
      const now = b.spans.reduce((max, sp) => (sp.end > max ? sp.end : max), b.spans[0].end);
      const lines = timeline(
        b.spans.map((sp) => ({
          label: sp.label,
          start: sp.start,
          end: sp.end,
          color: tone(sp.tone, t),
          emphasis: sp.tone === 'current' || sp.tone === 'flagship',
        })),
        { width: w, pen, theme: t ?? PLAIN_THEME, now },
      );
      return lines.length > 0 ? lines : [''];
    }

    case 'bars': {
      if (b.rows.length === 0) return [''];
      const pen = t ? colorPen() : plainPen();
      const lines = bars(
        b.rows.map((r) => ({ label: r.label, value: r.value, color: tone(r.tone, t) })),
        { width: w, pen, theme: t ?? PLAIN_THEME, labelW: Math.min(26, Math.floor(w / 2)) },
      );
      return lines.length > 0 ? lines : [''];
    }

    default:
      return [''];
  }
}

/** Stand-in so the chart helpers have a Theme to read in plain mode. */
const PLAIN_THEME: Theme = {
  name: 'plain',
  bg: '#000000',
  fg: '#ffffff',
  dim: '#888888',
  muted: '#666666',
  accent: '#ffffff',
  accent2: '#ffffff',
  accent3: '#ffffff',
  border: '#444444',
  borderActive: '#ffffff',
  selBg: '#ffffff',
  selFg: '#000000',
};

/** Semantic tone to a concrete colour from the active theme. */
function tone(name: Tone, t: Theme | null): string {
  const theme = t ?? PLAIN_THEME;
  switch (name) {
    case 'current':
      return theme.accent2;
    case 'flagship':
      return theme.accent;
    case 'past':
      return theme.muted;
    case 'accent':
      return theme.accent;
    case 'accent2':
      return theme.accent2;
    case 'accent3':
      return theme.accent3;
  }
}

/** Themed block rendering. Every line is exactly `w` wide and ends with RESET. */
export function renderBlocks(body: Body, w: number, theme: Theme): string[] {
  const cw = Math.max(1, w | 0);
  const out: string[] = [];
  for (const b of body) {
    for (const line of renderBlock(b, cw, theme)) out.push(`${exact(line, cw)}${RESET}`);
  }
  return out;
}

/** The same structure with no escape sequences at all, for pipes and pagers. */
export function renderPlain(body: Body, w: number): string[] {
  const cw = Math.max(1, w | 0);
  const out: string[] = [];
  for (const b of body) {
    for (const line of renderBlock(b, cw, null)) out.push(exact(line, cw));
  }
  return out;
}

/** Line count a body occupies at `w` columns. Used to clamp content scroll. */
export function bodyHeight(body: Body, w: number): number {
  const cw = Math.max(1, w | 0);
  let n = 0;
  for (const b of body) n += renderBlock(b, cw, null).length;
  return n;
}

/* ------------------------------------------------------------------ *
 * Regions
 * ------------------------------------------------------------------ */

function headerBar(state: EngineState, cols: number, theme: Theme): string {
  const here = displayPath(state.open ?? state.cwd);
  const left = ` ${bold(paint(theme.accent, SITE))} `;
  const mid = paint(theme.fg, here);
  const flag = state.crt ? `crt ${DOT} ` : '';
  const right = `${paint(theme.dim, `${flag}${state.themeName}`)} ${paint(theme.accent2, '●')} `;
  return barLine(cols, theme.border, left, mid, right);
}

function statusBar(state: EngineState, cols: number, theme: Theme): string {
  const hints: Record<Focus, string> = {
    nav: `↑↓ move ${DOT} ⏎ open ${DOT} ← up ${DOT} tab pane`,
    content: `↑↓ scroll ${DOT} pgup/pgdn page ${DOT} tab pane`,
    prompt: `↑↓ history ${DOT} tab complete ${DOT} ⏎ run`,
  };
  // The badge sets its own background, then hands the strip fill back.
  const badge =
    `${bgHex(theme.accent)}${fgHex(theme.bg)} ${state.focus.toUpperCase()} ` +
    `${bgHex(theme.border)}${fgHex(theme.dim)} `;
  const left = `${badge}${hints[state.focus]}`;
  const right = state.effect ? `${paint(theme.accent2, `▶ ${state.effect}`)} ` : '';
  return barLine(cols, theme.border, left, '', right);
}

/**
 * The prompt.
 *
 * The prefix is fixed and the buffer scrolls under it, so a command longer than
 * the terminal is wide still shows the text around the caret rather than its
 * first screenful. caretCol comes back measured in visible columns from the end
 * of the prefix, which is the only thing the hardware cursor can be placed by.
 */
function promptLine(
  state: EngineState,
  cols: number,
  theme: Theme,
): { line: string; prefixW: number; caretCol: number } {
  const focused = state.focus === 'prompt';
  const path = displayPath(state.cwd);
  const prefixW = width(`${path} $ `);
  const prefix =
    `${paint(focused ? theme.accent2 : theme.muted, path)} ` +
    `${paint(focused ? theme.borderActive : theme.muted, '$')} `;

  const buffer = oneLine(state.input);
  // One column past the last character has to stay free for the caret to sit in.
  const room = Math.max(0, cols - prefixW);
  const caretAt = clamp(state.cursor, 0, buffer.length);
  const caretCol = width(buffer.slice(0, caretAt));
  const off = room > 0 ? Math.max(0, caretCol - (room - 1)) : 0;
  const input = paint(theme.fg, sliceCols(buffer, off, room));

  const hint = 'type help';
  // The hint only appears on an empty buffer, where it cannot fight the caret.
  const tail =
    focused && buffer === '' && room >= width(hint) + 2
      ? `${' '.repeat(room - width(hint) - 1)}${dim(paint(theme.muted, hint))} `
      : '';

  return {
    line: `${exact(`${prefix}${input}${tail}`, cols)}${RESET}`,
    prefixW,
    caretCol: caretCol - off,
  };
}

/** Sidebar cells, each exactly SIDEBAR_W wide and self-terminating. */
function sidebarCells(state: EngineState, root: FsNode, rows: number, theme: Theme): string[] {
  const out: string[] = [];
  if (rows <= 0) return out;

  const dir = resolvePath(root, state.cwd);
  const entries = listDir(dir);
  const headColour = state.focus === 'nav' ? theme.borderActive : theme.border;

  // Heading and its underline are the first thing to go on a short viewport.
  let listRows = rows;
  if (rows >= 2) {
    const label = truncate(dir?.title ?? displayPath(state.cwd), SIDEBAR_W - 1, '');
    out.push(`${exact(` ${bold(paint(theme.muted, label))}`, SIDEBAR_W)}${RESET}`);
    listRows -= 1;
  }
  if (rows >= 3) {
    out.push(`${exact(rule(SIDEBAR_W, headColour), SIDEBAR_W)}${RESET}`);
    listRows -= 1;
  }

  // Window the list so the selection is always on screen.
  const sel = clamp(state.navIndex, 0, Math.max(0, entries.length - 1));
  let start = 0;
  if (entries.length > listRows && listRows > 0) {
    start = clamp(sel - Math.floor((listRows - 1) / 2), 0, entries.length - listRows);
  }

  for (let i = 0; i < listRows; i += 1) {
    const node = entries[start + i];
    if (!node) {
      out.push(`${' '.repeat(SIDEBAR_W)}${RESET}`);
      continue;
    }
    const label = nodeLabel(node);
    const selected = start + i === sel;
    if (selected) {
      const text = exact(`${MARK_SEL}${label}`, SIDEBAR_W);
      out.push(`${bgHex(theme.selBg)}${fgHex(theme.selFg)}${text}${RESET}`);
    } else {
      const text = `${MARK_OFF}${paint(kindColour(node, theme), label)}`;
      out.push(`${exact(text, SIDEBAR_W)}${RESET}`);
    }
  }
  return out;
}

/** The narrow-viewport replacement for the sidebar: one inline scrolling row. */
function navStrip(state: EngineState, root: FsNode, cols: number, theme: Theme): string {
  const entries = listDir(resolvePath(root, state.cwd));
  if (entries.length === 0) {
    return `${exact(` ${dim(paint(theme.muted, '(empty)'))}`, cols)}${RESET}`;
  }
  const sel = clamp(state.navIndex, 0, entries.length - 1);

  // Lay the strip out one glyph at a time in visible columns. Code-unit
  // coordinates would drift the moment a name carries a wide or astral
  // character, and slicing on them can cut a surrogate pair in half.
  type Cell = { ch: string; col: number; w: number; colour: string | null; selected: boolean };
  const cells: Cell[] = [];
  let pos = 0;
  const push = (text: string, colour: string | null, selected: boolean): void => {
    for (const ch of text) {
      const cw = width(ch);
      cells.push({ ch, col: pos, w: cw, colour, selected });
      pos += cw;
    }
  };

  push(' ', null, false);
  let selStart = 0;
  let selEnd = 0;
  entries.forEach((node, i) => {
    if (i > 0) push('  ', null, false);
    if (i === sel) selStart = pos;
    push(` ${nodeLabel(node)} `, kindColour(node, theme), i === sel);
    if (i === sel) selEnd = pos;
  });

  // Scroll just far enough to keep the whole selection on screen.
  let off = 0;
  if (selEnd > cols) off = selEnd - cols;
  if (selStart < off) off = selStart;
  off = clamp(off, 0, Math.max(0, pos - cols));
  const end = off + cols;

  // Coalesce runs so a 72-column strip is a handful of escapes, not seventy.
  type Run = { text: string; colour: string | null; selected: boolean };
  const runs: Run[] = [];
  for (const cell of cells) {
    if (cell.col + cell.w <= off || cell.col >= end) continue;
    // Half a wide glyph would desync every column after it; show a space.
    const piece = cell.col >= off && cell.col + cell.w <= end ? cell.ch : ' ';
    const last = runs[runs.length - 1];
    if (last && last.colour === cell.colour && last.selected === cell.selected) last.text += piece;
    else runs.push({ text: piece, colour: cell.colour, selected: cell.selected });
  }

  let out = '';
  for (const r of runs) {
    if (r.selected) out += `${bgHex(theme.selBg)}${fgHex(theme.selFg)}${r.text}${RESET}`;
    else if (r.colour) out += paint(r.colour, r.text);
    else out += r.text;
  }
  return `${exact(out, cols)}${RESET}`;
}

/**
 * A directory rendered as an index page: title, summary, then children.
 *
 * A null theme strips every escape, exactly like renderBlock, so paneHeight can
 * count the pane through the same branches that draw it.
 */
function indexLines(dir: FsNode | null, w: number, theme: Theme | null): string[] {
  const cw = Math.max(1, w | 0);
  const c = (hex: string, s: string): string => (theme ? paint(hex, s) : s);
  const dm = (s: string): string => (theme ? dim(s) : s);
  const row = (s: string): string => (theme ? `${exact(s, cw)}${RESET}` : exact(s, cw));

  if (!dir) return [row(c(theme ? theme.accent3 : '', 'no such directory'))];

  // The root node's name is the empty string, so fall through it with || here.
  const head: Block[] = [{ t: 'h', level: 1, text: dir.title || dir.name || '/' }];
  if (dir.summary) head.push({ t: 'blank' }, { t: 'p', text: dir.summary });
  // A directory may carry a body of its own, which is how /writing shows the
  // essay counts as a chart above its listing.
  if (dir.body?.length) head.push({ t: 'blank' }, ...dir.body);
  head.push({ t: 'blank' });
  const out = theme ? renderBlocks(head, cw, theme) : renderPlain(head, cw);

  const entries = listDir(dir);
  if (entries.length === 0) {
    out.push(row(dm(c(theme ? theme.muted : '', '(empty)'))));
    return out;
  }
  // Summaries only earn their column when there is room for both.
  const twoCol = cw >= INDEX_NAME_W + 14;
  for (const node of entries) {
    const name = padEnd(nodeLabel(node), twoCol ? INDEX_NAME_W : 0);
    const label = c(theme ? kindColour(node, theme) : '', name);
    const tail =
      twoCol && node.summary ? ` ${dm(c(theme ? theme.muted : '', node.summary))}` : '';
    out.push(row(`  ${label}${tail}`));
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Frame
 * ------------------------------------------------------------------ */

/**
 * Whatever the content pane is currently showing: an open file's body, or the
 * current directory rendered as an index. Exported so the engine can measure
 * the pane with the same code path that draws it, which is what keeps scroll
 * clamping honest.
 *
 * A missing path, or a node with no body, falls back to the cwd index rather
 * than erroring, so a stale state.open cannot blank the screen.
 */
export function paneLines(
  state: EngineState,
  root: FsNode,
  innerW: number,
  theme: Theme,
): string[] {
  const openBody = state.open ? resolvePath(root, state.open)?.body : undefined;
  return openBody
    ? renderBlocks(openBody, innerW, theme)
    : indexLines(resolvePath(root, state.cwd), innerW, theme);
}

/**
 * Line count of the content pane at a given inner width. Counted through the
 * plain path, which walks the identical branches for a fraction of the string
 * work; the theme is taken so callers can stay symmetric with paneLines.
 */
export function paneHeight(
  state: EngineState,
  root: FsNode,
  innerW: number,
  _theme: Theme,
): number {
  const openBody = state.open ? resolvePath(root, state.open)?.body : undefined;
  return openBody
    ? bodyHeight(openBody, innerW)
    : indexLines(resolvePath(root, state.cwd), innerW, null).length;
}

export function renderFrame(
  state: EngineState,
  root: FsNode,
  viewport: Viewport,
  theme: Theme,
): Frame {
  // Geometry is shared with the engine so scroll clamping cannot drift from
  // what is actually drawn. See ./layout.
  const g = geometry(state, viewport);
  const { cols, rows, narrow, hasHeader, hasNav, hasStatus, hasPrompt } = g;
  const { logRows, hasLogRule, bodyRows, sidebarW, gutter, barW, innerW } = g;

  const lines: string[] = [];
  if (hasHeader) lines.push(headerBar(state, cols, theme));
  if (hasNav) lines.push(navStrip(state, root, cols, theme));

  /* ---- body ---- */

  const content = paneLines(state, root, innerW, theme);

  const maxScroll = Math.max(0, content.length - bodyRows);
  const scroll = clamp(state.contentScroll, 0, maxScroll);
  const overflow = content.length > bodyRows && bodyRows > 0;

  const thumbH = overflow
    ? clamp(Math.round((bodyRows * bodyRows) / content.length), 1, bodyRows)
    : 0;
  const thumbTop =
    overflow && maxScroll > 0 ? Math.round((scroll / maxScroll) * (bodyRows - thumbH)) : 0;

  const cells = narrow ? [] : sidebarCells(state, root, bodyRows, theme);
  const divider = `${fgHex(state.focus === 'content' ? theme.borderActive : theme.border)}${BOX.v}${RESET}`;
  const blankCell = `${' '.repeat(Math.max(0, sidebarW))}${RESET}`;

  for (let i = 0; i < bodyRows; i += 1) {
    // Content lines already self-terminate; blanks have to be made to match.
    const text = content[scroll + i] ?? `${' '.repeat(innerW)}${RESET}`;
    let bar = '';
    if (barW > 0) {
      bar = overflow
        ? i >= thumbTop && i < thumbTop + thumbH
          ? fillCells(1, state.focus === 'content' ? theme.borderActive : theme.muted)
          : fillCells(1, theme.border)
        : ' ';
    }
    const cell = exact(text, innerW);
    const pane = `${' '.repeat(gutter)}${cell}${cell.endsWith(RESET) ? '' : RESET}${bar}`;
    const line = narrow ? pane : `${cells[i] ?? blankCell}${divider}${pane}`;
    lines.push(`${exact(line, cols)}${RESET}`);
  }

  /* ---- log ---- */

  if (hasLogRule) {
    lines.push(rule(cols, state.focus === 'prompt' ? theme.borderActive : theme.border));
    const shown = state.log.slice(-logRows);
    const hidden = state.log.length - shown.length;
    for (const [i, entry] of shown.entries()) {
      // Say so when output ran off the top, rather than silently truncating.
      const line =
        i === 0 && hidden > 0
          ? paint(theme.muted, `${DOT}${DOT}${DOT} ${hidden} earlier line${hidden === 1 ? '' : 's'}`)
          : oneLine(entry);
      lines.push(`${exact(line, cols)}${RESET}`);
    }
  }

  /* ---- chrome ---- */

  if (hasStatus) lines.push(statusBar(state, cols, theme));

  let cursor: Frame['cursor'] = null;
  if (hasPrompt) {
    const { line, prefixW, caretCol } = promptLine(state, cols, theme);
    lines.push(line);
    if (state.focus === 'prompt') {
      cursor = { row: rows, col: clamp(prefixW + caretCol + 1, 1, cols) };
    }
  }

  return { lines, cursor };
}
