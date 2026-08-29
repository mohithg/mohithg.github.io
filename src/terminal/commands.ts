/**
 * The command table.
 *
 * Everything a visitor can type lands here. Commands are pure: they read a
 * CommandCtx and return a CommandOutput describing what should change. The
 * engine, never this module, mutates state. That separation is what lets the
 * identical table run under xterm.js, inside a Worker and over a real TTY.
 *
 * Output lines are wrapped to a comfortable measure and deliberately left
 * unpadded. The log pane owns its own framing, so padding to the viewport here
 * would fight it. Every line still terminates in RESET so colour cannot bleed
 * into the row below.
 */

import type { Block, Body, Command, CommandCtx, CommandOutput, FontSize, FsNode, Theme } from './types';
import * as ansi from './ansi';
import { RESET } from './ansi';
import {
  displayPath,
  listDir,
  normalizePath,
  resolvePath,
  search,
  walk,
} from './fs';
import { THEMES, themeNames } from './theme';
import { bannerWidth, renderBanner } from './banner';
import { renderBlocks } from './render';
import { match, fallbackText } from '../components/Chat/match';
import { CAREER } from '../lib/career';
import { QNA, SUGGESTED_QUESTIONS } from '../lib/qna';
import { SITE } from '../lib/site';

/* ------------------------------------------------------------------ *
 * Small shared helpers
 * ------------------------------------------------------------------ */

/** Terminate a log line. Cheap, but it is the rule the whole palette relies on. */
const L = (s: string): string => `${s}${RESET}`;

/**
 * Column count we are willing to trust. A host can hand us a zero mid-resize or
 * a fraction from half-measured pixel maths, and both would poison every
 * repeat() and padEnd() downstream.
 */
function viewCols(ctx: CommandCtx): number {
  const c = Math.floor(ctx.viewport.cols);
  return Number.isFinite(c) && c > 0 ? c : 80;
}

/**
 * Usable measure for prompt output. Capped well short of a wide monitor
 * because prose past ~96 columns stops being readable, and floored at 4 so the
 * wrapper is never asked for a width it cannot make progress at.
 */
function outWidth(ctx: CommandCtx): number {
  return Math.max(4, Math.min(viewCols(ctx) - 4, 96));
}

const HOST = SITE.domain;
const USER = 'mohith';
const IP = '104.21.17.236'; // Same prop address the boot handshake uses.
const SHELL = 'zsh 5.9';

/* ------------------------------------------------------------------ *
 * Calendar maths
 *
 * Done in integers rather than through Date. Everything in here is pure and
 * snapshot-tested, and a Date would drag in the host's timezone through the
 * back door the first time somebody reached for a non-UTC getter. These are
 * Hinnant's days-from-civil pair, verified against Date over a 100 year span.
 * ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

function daysFromCivil(y: number, m: number, d: number): number {
  const yy = y - (m <= 2 ? 1 : 0);
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

function civilFromDays(z: number): { y: number; m: number; d: number } {
  const zz = z + 719_468;
  const era = Math.floor(zz / 146_097);
  const doe = zz - era * 146_097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

/** Split a millisecond instant into whole days plus the remainder of the day. */
function splitDay(ms: number): { days: number; msOfDay: number } {
  const days = Math.floor(ms / DAY_MS);
  return { days, msOfDay: ms - days * DAY_MS };
}

/**
 * Uptime runs from the start of the earliest chapter in CAREER, so it can never
 * disagree with what `cat career.md` and `cat resume.md` print. Hardcoding a
 * date here previously made uptime claim a year more than the rest of the site.
 */
const CAREER_START = (() => {
  const earliest = CAREER.reduce((min, c) => (c.start < min ? c.start : min), CAREER[0].start);
  const [y, m] = earliest.split('-').map(Number);
  return daysFromCivil(y, m, 1) * DAY_MS;
})();

function uptimeParts(now: number): { years: number; days: number } {
  const totalDays = Math.max(0, Math.floor((now - CAREER_START) / DAY_MS));
  const years = Math.floor(totalDays / 365.25);
  const days = totalDays - Math.floor(years * 365.25);
  return { years, days };
}

function uptimeText(now: number): string {
  const { years, days } = uptimeParts(now);
  return `${years} years, ${days} days`;
}

/** Fixed +05:30. Formatting has to be offset-explicit or snapshots drift by TZ. */
const IST_OFFSET_MS = 330 * 60_000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');

function stamp(now: number): string {
  const { days, msOfDay } = splitDay(now + IST_OFFSET_MS);
  const { y, m, d } = civilFromDays(days);
  // 1970-01-01 was a Thursday, hence the +11 rather than a bare +4: it keeps
  // the modulo positive for instants before the epoch.
  const weekday = WEEKDAYS[((days % 7) + 11) % 7];
  const s = Math.floor(msOfDay / 1000);
  return (
    `${weekday} ${pad2(d)} ${MONTHS[m - 1]} ${y} ` +
    `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)} IST`
  );
}

function clockText(now: number): string {
  const s = Math.floor(splitDay(now + IST_OFFSET_MS).msOfDay / 1000);
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`;
}

/** Every fabricated number in here is seeded off ctx.now, never Math.random. */
function seedOf(ctx: CommandCtx): number {
  return Math.floor(ctx.now / 1000) >>> 0;
}

/* ------------------------------------------------------------------ *
 * Coloured line builders
 * ------------------------------------------------------------------ */

function err(theme: Theme, text: string): string {
  return L(ansi.paint(theme.accent3, text));
}

function note(theme: Theme, text: string): string {
  return L(ansi.paint(theme.muted, text));
}

function body(theme: Theme, text: string): string {
  return L(ansi.paint(theme.fg, text));
}

/** A key/value row, aligned by the caller. */
function kv(theme: Theme, k: string, v: string, keyW = 0): string {
  const key = ansi.padEnd(ansi.bold(ansi.paint(theme.accent, k)), keyW);
  return L(`${key}${ansi.paint(theme.muted, ' : ')}${ansi.paint(theme.fg, v)}`);
}

/** Solid chips. Background-coloured spaces, never block glyphs. */
function swatchRow(hexes: readonly string[], cell: number): string {
  return L(hexes.map((h) => `${ansi.bgHex(h)}${' '.repeat(cell)}`).join(''));
}

function wrapPlain(theme: Theme, text: string, w: number, indent = ''): string[] {
  // Floor at 2: ansi.wrap cannot make progress on a wide glyph in one column.
  const avail = Math.max(2, w - ansi.width(indent));
  return ansi.wrap(text, avail).map((l) => L(`${indent}${ansi.paint(theme.fg, l)}`));
}

/* ------------------------------------------------------------------ *
 * Markdown-lite, the dialect the Q&A corpus is written in
 * ------------------------------------------------------------------ */

type RunStyle = 'plain' | 'strong' | 'em' | 'link';
type Run = { text: string; style: RunStyle };

const INLINE_SRC = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)]+)\)/.source;

function parseInline(md: string): Run[] {
  const runs: Run[] = [];
  let last = 0;
  // Built per call rather than hoisted. A module-scoped /g regex carries
  // lastIndex between calls, which is exactly the kind of state that survives
  // a resize and prints garbage on the next frame.
  const re = new RegExp(INLINE_SRC, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    if (m.index > last) runs.push({ text: md.slice(last, m.index), style: 'plain' });
    if (m[1] !== undefined) runs.push({ text: m[1], style: 'strong' });
    else if (m[2] !== undefined) runs.push({ text: m[2], style: 'em' });
    else runs.push({ text: m[3], style: 'link' });
    last = m.index + m[0].length;
  }
  if (last < md.length) runs.push({ text: md.slice(last), style: 'plain' });
  return runs;
}

function paintRun(theme: Theme, style: RunStyle, s: string): string {
  switch (style) {
    case 'strong':
      return ansi.bold(ansi.paint(theme.fg, s));
    case 'em':
      return ansi.italic(ansi.paint(theme.dim, s));
    case 'link':
      return ansi.underline(ansi.paint(theme.accent, s));
    default:
      return ansi.paint(theme.dim, s);
  }
}

/**
 * Wrap styled runs, not styled strings. Wrapping after colouring is the classic
 * way to get off-by-escape-sequence line lengths, so measurement happens on the
 * plain word and paint happens once the word has a home.
 */
function wrapRuns(runs: readonly Run[], w: number, theme: Theme, indent: string): string[] {
  const out: string[] = [];
  const avail = Math.max(2, w - ansi.width(indent));

  let cur = ''; // already painted
  let curW = 0;
  let buf = ''; // still-plain text belonging to bufStyle
  let bufStyle: RunStyle = 'plain';
  let pending = false; // a space is owed before the next word

  // Consecutive words of one style share a single escape pair. Painting every
  // word separately triples the byte count for no visible gain.
  const settle = (): void => {
    if (buf !== '') {
      cur += paintRun(theme, bufStyle, buf);
      buf = '';
    }
  };
  const flush = (): void => {
    settle();
    if (curW > 0) out.push(L(`${indent}${cur}`));
    cur = '';
    curW = 0;
  };

  for (const run of runs) {
    for (const part of run.text.split(/(\s+)/)) {
      if (part === '') continue;

      if (/^\s+$/.test(part)) {
        const breaks = (part.match(/\n/g) ?? []).length;
        if (breaks > 0) {
          flush();
          if (breaks > 1) out.push(L(''));
          pending = false;
        } else {
          pending = curW > 0;
        }
        continue;
      }

      let word = part;
      // A single token wider than the measure gets chopped rather than
      // blowing the line width. Chopping is by display width, not by code
      // unit, so a run of full-width glyphs cannot smuggle two cells per
      // character past the measure or split a surrogate pair.
      while (ansi.width(word) > avail) {
        const head = ansi.truncate(word, avail, '');
        // avail of 1 against a width-2 glyph yields nothing back; take the
        // codepoint anyway and overflow by one rather than spin forever.
        const piece = head === '' ? String.fromCodePoint(word.codePointAt(0) as number) : head;
        flush();
        pending = false;
        out.push(L(`${indent}${paintRun(theme, run.style, piece)}`));
        word = word.slice(piece.length);
      }

      const need = ansi.width(word) + (pending ? 1 : 0);
      if (curW > 0 && curW + need > avail) {
        flush();
        pending = false;
      }
      if (pending && curW > 0) {
        // Inside a run the space joins the buffer; across a style boundary it
        // is emitted bare, so a gap never picks up the underline of a link.
        if (buf !== '' && bufStyle === run.style) {
          buf += ' ';
        } else {
          settle();
          cur += ' ';
        }
        curW += 1;
      }
      pending = false;
      if (buf !== '' && bufStyle !== run.style) settle();
      bufStyle = run.style;
      buf += word;
      curW += ansi.width(word);
    }
  }
  flush();
  return out;
}

function renderMarkdown(md: string, w: number, theme: Theme, indent = '  '): string[] {
  return wrapRuns(parseInline(md), w, theme, indent);
}

/* ------------------------------------------------------------------ *
 * Parsing
 * ------------------------------------------------------------------ */

type Token = { text: string; start: number; end: number };

/**
 * Split on whitespace, honouring double quotes so `ask "why hire you?"` arrives
 * as one argument. Single quotes are left alone; apostrophes are far more
 * common than shell quoting in a question.
 */
function tokenizeWithPos(raw: string): Token[] {
  const out: Token[] = [];
  let cur = '';
  let start = -1;
  let quoted = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (start < 0) start = i;
      quoted = !quoted;
      continue;
    }
    if (!quoted && /\s/.test(ch)) {
      if (start >= 0) out.push({ text: cur, start, end: i });
      cur = '';
      start = -1;
      continue;
    }
    if (start < 0) start = i;
    cur += ch;
  }
  if (start >= 0) out.push({ text: cur, start, end: raw.length });
  return out;
}

function tokenize(raw: string): string[] {
  return tokenizeWithPos(raw).map((t) => t.text);
}

/** Flags first, operands after. Combined short flags (`-al`) expand. */
function splitFlags(args: readonly string[]): { flags: Set<string>; rest: string[] } {
  const flags = new Set<string>();
  const rest: string[] = [];
  for (const a of args) {
    if (a.length > 1 && a.startsWith('-') && !/^-\d/.test(a)) {
      for (const ch of a.slice(1)) flags.add(ch);
    } else {
      rest.push(a);
    }
  }
  return { flags, rest };
}

/* ------------------------------------------------------------------ *
 * Did-you-mean
 * ------------------------------------------------------------------ */

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let row = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = row;
    row = swap;
  }
  return prev[b.length];
}

/**
 * Nearest visible command. Hidden commands are excluded on purpose: a
 * suggestion that leaks `sudo` would give away the joke before anyone finds it.
 */
function didYouMean(name: string): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const cmd of COMMANDS) {
    if (cmd.hidden) continue;
    for (const candidate of [cmd.name, ...(cmd.aliases ?? [])]) {
      const d = editDistance(name, candidate);
      if (d < bestD) {
        bestD = d;
        best = cmd.name;
      }
    }
  }
  const budget = name.length <= 4 ? 1 : name.length <= 7 ? 2 : 3;
  return best !== null && bestD <= budget ? best : null;
}

/* ------------------------------------------------------------------ *
 * Filesystem shims used by several commands
 * ------------------------------------------------------------------ */

function nodeLabel(theme: Theme, node: FsNode): string {
  if (node.kind === 'dir') return ansi.bold(ansi.paint(theme.accent, `${node.name}/`));
  if (node.kind === 'link') return ansi.paint(theme.accent3, `${node.name}@`);
  return ansi.paint(theme.fg, node.name);
}

function plainLabel(node: FsNode): string {
  if (node.kind === 'dir') return `${node.name}/`;
  if (node.kind === 'link') return `${node.name}@`;
  return node.name;
}

function blockText(b: Block): string {
  switch (b.t) {
    case 'h':
    case 'p':
    case 'li':
    case 'code':
    case 'quote':
      return b.text;
    case 'kv':
      return `${b.k}: ${b.v}`;
    case 'metric':
      return `${b.value} ${b.label}`;
    case 'tags':
      return b.items.join(', ');
    case 'link':
      return `${b.label} ${b.href}`;
    default:
      return '';
  }
}

/** Stand-in for st_size: the byte count of the rendered prose. */
function fileSize(node: FsNode): number {
  if (node.kind === 'dir') return (node.children?.length ?? 0) * 96 + 128;
  return (node.body ?? []).reduce((n, b) => n + blockText(b).length + 1, 0);
}

function modeString(node: FsNode): string {
  if (node.kind === 'dir') return 'drwxr-xr-x';
  if (node.kind === 'link') return 'lrwxr-xr-x';
  return '-rw-r--r--';
}

function countFilesUnder(root: FsNode, names: readonly string[]): number {
  for (const n of names) {
    const node = resolvePath(root, `/${n}`);
    if (node && node.kind === 'dir') {
      return walk(node).filter((x) => x.kind === 'file').length;
    }
  }
  return 0;
}

/* ------------------------------------------------------------------ *
 * cat, shared by cat / resume / the sidebar shortcuts
 * ------------------------------------------------------------------ */

function renderFile(node: FsNode, ctx: CommandCtx): string[] {
  const { theme } = ctx;
  const w = outWidth(ctx);
  const lines: string[] = [];
  const title = node.title ?? node.name;

  lines.push(L(ansi.bold(ansi.paint(theme.accent, ansi.truncate(title, w)))));
  const ruleW = Math.max(1, Math.min(w, ansi.width(title) + 8));
  lines.push(L(ansi.paint(theme.border, ansi.BOX.h.repeat(ruleW))));

  if (node.body && node.body.length > 0) {
    // The header above already prints the title. Nearly every body opens with
    // an h1 of the same string, so drop it rather than saying it twice.
    const first = node.body[0];
    const body =
      first && first.t === 'h' && first.level === 1 && first.text === title
        ? node.body.slice(1)
        : node.body;
    lines.push(...renderBlocks(body, w, theme));
  } else {
    lines.push(note(theme, '(empty)'));
  }
  if (node.href) {
    lines.push(L(''));
    lines.push(
      L(
        `${ansi.paint(theme.muted, 'web ')}${ansi.underline(ansi.paint(theme.accent, node.href))}` +
          `${ansi.paint(theme.muted, `   open ${node.name}`)}`,
      ),
    );
  }
  return lines;
}

/* ------------------------------------------------------------------ *
 * neofetch
 * ------------------------------------------------------------------ */

const BANNER_TEXT = 'MOHITH';

// Six chromatics stay fixed so the strip reads as a real terminal palette; the
// two ends borrow from the theme so it still belongs to whatever is loaded.
const CHIPS_DARK = ['#E5484D', '#30A46C', '#F5D90A', '#0091FF', '#8E4EC6', '#00C2C2'] as const;
const CHIPS_BRIGHT = ['#FF6369', '#4CC38A', '#FFE629', '#52A9FF', '#BF7AF0', '#5AF1F1'] as const;

function neofetchInfo(ctx: CommandCtx): string[] {
  const { theme, state, viewport, root } = ctx;
  const head =
    ansi.bold(ansi.paint(theme.accent2, USER)) +
    ansi.paint(theme.muted, '@') +
    ansi.bold(ansi.paint(theme.accent2, HOST));

  const rows: readonly [string, string][] = [
    ['OS', `${HOST} (static)`],
    ['Host', 'Astro 5 on GitHub Pages, behind Cloudflare'],
    ['Kernel', 'terminal-engine 1.0.0'],
    ['Shell', SHELL],
    ['Uptime', uptimeText(ctx.now)],
    ['Resolution', `${viewport.cols}x${viewport.rows}`],
    ['Terminal', 'xterm.js'],
    ['Theme', state.themeName],
    ['Case studies', String(countFilesUnder(root, ['work', 'case-studies', 'projects']))],
    ['Essays', String(countFilesUnder(root, ['writing', 'essays', 'blog', 'posts']))],
    ['Contact', SITE.email],
  ];

  const keyW = rows.reduce((n, [k]) => Math.max(n, ansi.width(k)), 0);
  const lines: string[] = [L(head), L(ansi.paint(theme.border, ansi.BOX.h.repeat(ansi.width(head))))];
  for (const [k, v] of rows) lines.push(kv(theme, k, v, keyW + 2));

  lines.push(L(''));
  lines.push(swatchRow([theme.border, ...CHIPS_DARK, theme.dim], 3));
  lines.push(swatchRow([theme.muted, ...CHIPS_BRIGHT, theme.fg], 3));
  return lines;
}

function neofetch(ctx: CommandCtx): string[] {
  const { theme } = ctx;
  const w = outWidth(ctx);
  // Clamp before measuring: the email row is the long one, and letting it set
  // infoW would push the banner down a scale for a column nobody can see.
  const info = neofetchInfo(ctx).map((l) => (ansi.width(l) > w ? L(ansi.truncate(l, w)) : l));
  const infoW = info.reduce((n, l) => Math.max(n, ansi.width(l)), 0);
  const gap = 3;

  let scale: 1 | 2 | null = null;
  if (bannerWidth(BANNER_TEXT, 2) + gap + infoW <= w) scale = 2;
  else if (bannerWidth(BANNER_TEXT, 1) + gap + infoW <= w) scale = 1;

  if (scale === null) {
    // Too narrow to sit side by side. Stack, and drop the banner entirely if
    // even the 1x form will not fit.
    const stacked = renderBanner(BANNER_TEXT, { cols: w, theme, scale: 1 });
    return [...(stacked.length > 0 ? [...stacked.map(L), L('')] : []), ...info];
  }

  const bw = bannerWidth(BANNER_TEXT, scale);
  const banner = renderBanner(BANNER_TEXT, { cols: bw, theme, scale });
  const rows = Math.max(banner.length, info.length);
  const bOff = Math.floor((rows - banner.length) / 2);
  const iOff = Math.floor((rows - info.length) / 2);

  const out: string[] = [];
  for (let i = 0; i < rows; i++) {
    const left = ansi.padEnd(banner[i - bOff] ?? '', bw);
    const right = info[i - iOff] ?? '';
    out.push(L(`${left}${' '.repeat(gap)}${right}`));
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Fallback resume, used only when the tree carries no resume node
 * ------------------------------------------------------------------ */

const RESUME_BODY: Body = [
  { t: 'h', text: 'Mohith G', level: 1 },
  { t: 'p', text: SITE.longTagline },
  { t: 'rule' },
  { t: 'h', text: 'Experience', level: 2 },
  // Derived, not typed out. The hand-written version had AthenaHealth starting
  // in 2014 and Navya inside a range that ended before it began.
  ...CAREER.map(
    (c): Block => ({
      t: 'kv',
      k: `${c.start.slice(0, 4)} to ${c.end === 'present' ? 'now' : c.end.slice(0, 4)}`,
      v: `${c.company}, ${c.role.toLowerCase()}`,
    }),
  ),
  { t: 'blank' },
  { t: 'h', text: 'Stack', level: 2 },
  {
    t: 'tags',
    items: [
      'TypeScript',
      'React',
      'Python',
      'Node',
      'Scala',
      'Postgres',
      'Kafka',
      'Kubernetes',
      'AWS',
      'LLM agents',
      'evals',
      'RAG',
    ],
  },
  { t: 'blank' },
  { t: 'h', text: 'Education', level: 2 },
  { t: 'p', text: 'Computer Science, gold medalist and batch topper, Saveetha Engineering College.' },
  { t: 'blank' },
  { t: 'link', label: 'Email', href: `mailto:${SITE.email}` },
  { t: 'link', label: 'GitHub', href: SITE.github },
  { t: 'link', label: 'LinkedIn', href: SITE.linkedin },
];

function findResumeNode(root: FsNode): FsNode | null {
  return walk(root).find((n) => n.kind === 'file' && /^resume\b/i.test(n.name)) ?? null;
}

/* ------------------------------------------------------------------ *
 * ask
 * ------------------------------------------------------------------ */

function renderAsk(question: string, ctx: CommandCtx): string[] {
  const { theme } = ctx;
  const w = outWidth(ctx);
  const lines: string[] = [];

  lines.push(L(`${ansi.paint(theme.muted, '? ')}${ansi.italic(ansi.paint(theme.fg, question))}`));
  lines.push(L(''));

  const result = match(question);

  if (result.kind === 'miss') {
    for (const l of fallbackText().split('\n')) {
      if (l === '') lines.push(L(''));
      else lines.push(...renderMarkdown(l, w, theme));
    }
    lines.push(L(''));
    for (const q of result.suggestions) {
      lines.push(
        L(`${ansi.paint(theme.accent, '  > ')}${ansi.paint(theme.dim, q.questions[0])}`),
      );
    }
    return lines;
  }

  lines.push(...renderMarkdown(result.qna.answer, w, theme));

  if (result.qna.citations && result.qna.citations.length > 0) {
    lines.push(L(''));
    for (const cite of result.qna.citations) {
      lines.push(
        L(
          `  ${ansi.paint(theme.accent2, '>')} ` +
            `${ansi.paint(theme.fg, cite.label)}  ` +
            `${ansi.underline(ansi.paint(theme.accent, cite.href))}`,
        ),
      );
    }
  }

  if (result.alternatives.length > 0) {
    lines.push(L(''));
    lines.push(note(theme, '  you could also ask'));
    for (const alt of result.alternatives) {
      lines.push(L(`  ${ansi.paint(theme.muted, 'ask')} ${ansi.paint(theme.dim, `"${alt.questions[0]}"`)}`));
    }
  }
  return lines;
}

/* ------------------------------------------------------------------ *
 * Effects
 * ------------------------------------------------------------------ */

const EFFECT_SPECS: readonly { id: string; desc: string }[] = [
  { id: 'fire', desc: 'the doom fire, in truecolour' },
  { id: 'plasma', desc: 'sinus plasma, demoscene issue' },
  { id: 'stars', desc: 'starfield at warp' },
  { id: 'tunnel', desc: 'texture tunnel' },
  { id: 'matrix', desc: 'the obvious one' },
  { id: 'scroller', desc: 'sine-wave greetz scroller' },
  { id: 'life', desc: "conway's life, seeded" },
];

const EFFECT_IDS = EFFECT_SPECS.map((e) => e.id);

function startEffect(id: string, ctx: CommandCtx): CommandOutput {
  return {
    effect: id,
    lines: [note(ctx.theme, `${id} running. any key stops it, or type stop.`)],
  };
}

/* ------------------------------------------------------------------ *
 * help groups
 * ------------------------------------------------------------------ */

const HELP_GROUPS: readonly { label: string; names: readonly string[] }[] = [
  { label: 'filesystem', names: ['ls', 'cd', 'pwd', 'cat', 'tree', 'find', 'grep', 'open'] },
  { label: 'mohith', names: ['whoami', 'ask', 'resume', 'contact', 'email'] },
  {
    label: 'system',
    names: ['neofetch', 'uname', 'date', 'uptime', 'echo', 'history', 'clear', 'exit'],
  },
  { label: 'appearance', names: ['theme', 'crt', 'font'] },
  { label: 'toys', names: [...EFFECT_IDS, 'stop'] },
];

function helpIndex(ctx: CommandCtx): string[] {
  const { theme } = ctx;
  const w = outWidth(ctx);
  // Two-space indent, a name column, then the description. The name column
  // gives ground first when the terminal is narrow, and the description drops
  // out entirely once there is nothing left worth reading.
  const nameW = Math.max(3, Math.min(11, w - 10));
  const descW = w - nameW - 2;
  const lines: string[] = [];

  for (const group of HELP_GROUPS) {
    lines.push(L(ansi.bold(ansi.paint(theme.accent2, group.label))));
    for (const name of group.names) {
      const cmd = findCommand(name);
      if (!cmd || cmd.hidden) continue;
      // One cell of the name column is always gutter, so a squeezed layout
      // never runs the name straight into its description.
      const label = ansi.padEnd(
        ansi.truncate(ansi.paint(theme.fg, cmd.name), Math.max(1, nameW - 1)),
        nameW,
      );
      const desc =
        descW >= 6 ? ansi.paint(theme.dim, ansi.truncate(cmd.desc, descW)) : '';
      lines.push(L(`  ${label}${desc}`));
    }
    lines.push(L(''));
  }

  lines.push(
    note(theme, 'help <command> for usage. tab completes. up and down walk history.'),
  );
  return lines;
}

function helpFor(cmd: Command, ctx: CommandCtx): string[] {
  const { theme } = ctx;
  const w = outWidth(ctx);
  const lines: string[] = [
    L(ansi.bold(ansi.paint(theme.accent, cmd.name))),
    L(`  ${ansi.paint(theme.fg, cmd.usage)}`),
    L(''),
    ...wrapPlain(theme, cmd.desc, w, '  '),
  ];
  if (cmd.aliases && cmd.aliases.length > 0) {
    lines.push(L(''));
    lines.push(note(theme, `  aliases: ${cmd.aliases.join(', ')}`));
  }
  return lines;
}

/* ------------------------------------------------------------------ *
 * Completion helpers reused by the table
 * ------------------------------------------------------------------ */

function completePath(partial: string, ctx: CommandCtx, dirsOnly = false): string[] {
  const slash = partial.lastIndexOf('/');
  const prefix = slash >= 0 ? partial.slice(0, slash + 1) : '';
  const base = slash >= 0 ? partial.slice(slash + 1) : partial;
  const dirPath = normalizePath(ctx.state.cwd, prefix === '' ? '.' : prefix);
  const node = resolvePath(ctx.root, dirPath);

  return listDir(node, base.startsWith('.'))
    .filter((c) => c.name.startsWith(base))
    .filter((c) => !dirsOnly || c.kind === 'dir')
    .map((c) => `${prefix}${c.name}${c.kind === 'dir' ? '/' : ''}`);
}

/* ------------------------------------------------------------------ *
 * The table
 * ------------------------------------------------------------------ */

export const COMMANDS: readonly Command[] = [
  /* ---------------- help ---------------- */
  {
    name: 'help',
    aliases: ['?', 'h'],
    usage: 'help [command]',
    desc: 'what you can type, grouped',
    complete: (partial) =>
      COMMANDS.filter((c) => !c.hidden && c.name.startsWith(partial)).map((c) => c.name),
    run: (args, _raw, ctx) => {
      if (args.length === 0) return { lines: helpIndex(ctx) };
      const target = findCommand(args[0].toLowerCase());
      if (!target) {
        return { lines: [err(ctx.theme, `help: no entry for '${args[0]}'`)] };
      }
      return { lines: helpFor(target, ctx) };
    },
  },

  /* ---------------- ls ---------------- */
  {
    name: 'ls',
    aliases: ['dir'],
    usage: 'ls [-a] [-l] [path]',
    desc: 'list a directory, -a for dotfiles, -l for the long form',
    complete: (partial, ctx) => completePath(partial, ctx),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const { flags, rest } = splitFlags(args);
      const arg = rest[0] ?? '.';
      const path = normalizePath(ctx.state.cwd, arg);
      const node = resolvePath(ctx.root, path);

      if (!node) return { lines: [err(theme, `ls: ${arg}: No such file or directory`)] };
      if (node.kind !== 'dir') {
        return { lines: [L(nodeLabel(theme, node))] };
      }

      const entries = listDir(node, flags.has('a'));
      if (entries.length === 0) return { lines: [] };

      if (flags.has('l')) {
        const w = outWidth(ctx);
        // mode(10) + gap(1) + size(6) + gap(2), then the name column and its
        // own two-space gutter. Budgeting up front is what keeps the row
        // exactly w wide instead of relying on the log pane's ellipsis.
        const FIXED = 10 + 1 + 6 + 2;
        const widest = entries.reduce((n, e) => Math.max(n, ansi.width(plainLabel(e))), 0);
        const nameW = Math.max(1, Math.min(widest, Math.max(1, w - FIXED - 2)));
        const room = Math.max(0, w - FIXED - nameW - 2);
        const lines = entries.map((e) => {
          const mode = ansi.paint(theme.muted, modeString(e));
          const size = ansi.paint(theme.dim, ansi.padStart(String(fileSize(e)), 6));
          const name = ansi.padEnd(ansi.truncate(nodeLabel(theme, e), nameW), nameW + 2);
          const summary =
            e.summary && room > 8
              ? ansi.paint(theme.muted, ansi.truncate(e.summary, room))
              : '';
          return L(`${mode} ${size}  ${name}${summary}`);
        });
        lines.push(note(theme, `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`));
        return { lines };
      }

      // Short form: column-packed, row major, like a real ls. Measured with
      // ansi.width so a name carrying a wide glyph still gets both its cells.
      const w = outWidth(ctx);
      const widest = entries.reduce((n, e) => Math.max(n, ansi.width(plainLabel(e))), 0);
      const colW = Math.max(1, Math.min(widest + 2, w));
      const cols = Math.max(1, Math.floor(w / colW));
      const lines: string[] = [];
      for (let i = 0; i < entries.length; i += cols) {
        const row = entries.slice(i, i + cols);
        lines.push(
          L(
            row
              .map((e) => ansi.padEnd(ansi.truncate(nodeLabel(theme, e), colW), colW))
              .join('')
              .trimEnd(),
          ),
        );
      }
      return { lines };
    },
  },

  /* ---------------- cd ---------------- */
  {
    name: 'cd',
    usage: 'cd [path]',
    desc: 'change directory, no argument goes home',
    complete: (partial, ctx) => completePath(partial, ctx, true),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      if (args.length === 0) return { navigate: '/' };

      const arg = args[0];
      const path = normalizePath(ctx.state.cwd, arg);
      const node = resolvePath(ctx.root, path);

      if (!node) return { lines: [err(theme, `cd: ${arg}: No such file or directory`)] };
      if (node.kind !== 'dir') return { lines: [err(theme, `cd: ${arg}: Not a directory`)] };
      return { navigate: path };
    },
  },

  /* ---------------- pwd ---------------- */
  {
    name: 'pwd',
    usage: 'pwd',
    desc: 'print the working directory',
    run: (_args, _raw, ctx) => ({ lines: [body(ctx.theme, ctx.state.cwd)] }),
  },

  /* ---------------- cat ---------------- */
  {
    name: 'cat',
    aliases: ['less', 'more', 'read'],
    usage: 'cat <file>',
    desc: 'read a file into the log',
    complete: (partial, ctx) => completePath(partial, ctx),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      if (args.length === 0) return { lines: [err(theme, 'usage: cat <file>')] };

      const arg = args[0];
      const path = normalizePath(ctx.state.cwd, arg);
      const node = resolvePath(ctx.root, path);

      if (!node) return { lines: [err(theme, `cat: ${arg}: No such file or directory`)] };
      if (node.kind === 'dir') return { lines: [err(theme, `cat: ${arg}: Is a directory`)] };

      return { lines: renderFile(node, ctx), navigate: node.path };
    },
  },

  /* ---------------- tree ---------------- */
  {
    name: 'tree',
    usage: 'tree [-L depth] [path]',
    desc: 'draw the subtree',
    complete: (partial, ctx) => completePath(partial, ctx, true),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const rest: string[] = [];
      let depth = 3;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '-L' && args[i + 1]) {
          depth = Math.max(1, Math.min(9, parseInt(args[i + 1], 10) || 3));
          i++;
        } else if (!args[i].startsWith('-')) {
          rest.push(args[i]);
        }
      }

      const arg = rest[0] ?? '.';
      const path = normalizePath(ctx.state.cwd, arg);
      const root = resolvePath(ctx.root, path);
      if (!root) return { lines: [err(theme, `tree: ${arg}: No such file or directory`)] };

      const w = outWidth(ctx);
      let dirs = 0;
      let files = 0;

      // Two passes: the summaries only line up once the widest stem plus name
      // is known, and that is not knowable until the whole subtree is walked.
      type Row = { stem: string; label: string; plainW: number; summary: string };
      const rows: Row[] = [];

      const walkNode = (node: FsNode, prefix: string, level: number): void => {
        if (level > depth) return;
        const kids = listDir(node);
        kids.forEach((kid, i) => {
          const last = i === kids.length - 1;
          const elbow = `${last ? ansi.BOX.bl : ansi.BOX.teeL}${ansi.BOX.h.repeat(2)} `;
          rows.push({
            stem: ansi.paint(theme.border, `${prefix}${elbow}`),
            label: nodeLabel(theme, kid),
            plainW: ansi.width(prefix) + ansi.width(elbow) + ansi.width(plainLabel(kid)),
            summary: kid.summary ?? '',
          });

          if (kid.kind === 'dir') {
            dirs++;
            walkNode(kid, `${prefix}${last ? '    ' : `${ansi.BOX.v}   `}`, level + 1);
          } else {
            files++;
          }
        });
      };
      walkNode(root, '', 1);

      const stemW = rows.reduce((n, r) => Math.max(n, r.plainW), 0);
      const room = w - stemW - 2;
      const lines: string[] = [L(ansi.bold(ansi.paint(theme.accent, displayPath(path))))];
      for (const r of rows) {
        // stemW is the maximum, so the gutter is never negative. Clamped
        // anyway: a negative repeat() is a throw, not a layout glitch.
        const gutter =
          r.summary !== '' && room >= 12 ? ' '.repeat(Math.max(0, stemW - r.plainW + 2)) : '';
        const summary =
          gutter === '' ? '' : ansi.paint(theme.muted, ansi.truncate(r.summary, room));
        lines.push(L(`${r.stem}${r.label}${gutter}${summary}`));
      }
      lines.push(L(''));
      lines.push(note(theme, `${dirs} directories, ${files} files`));
      return { lines };
    },
  },

  /* ---------------- find ---------------- */
  {
    name: 'find',
    usage: 'find <pattern>',
    desc: 'find nodes by name, title or summary',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const needle = args.filter((a) => !a.startsWith('-') && a !== '.').join(' ').trim();
      if (needle === '') return { lines: [err(theme, 'usage: find <pattern>')] };

      const hits = search(ctx.root, needle);
      if (hits.length === 0) return { lines: [note(theme, `find: no match for '${needle}'`)] };

      const w = outWidth(ctx);
      const widest = hits.reduce((n, h) => Math.max(n, ansi.width(h.path)), 0);
      const pathW = Math.max(1, Math.min(widest, Math.max(1, w - 2)));
      const room = Math.max(0, w - pathW - 2);
      const lines = hits.slice(0, 40).map((h) => {
        const painted =
          h.kind === 'dir' ? ansi.paint(theme.accent, h.path) : ansi.paint(theme.fg, h.path);
        const p = ansi.padEnd(ansi.truncate(painted, pathW), pathW + 2);
        const summary =
          h.summary && room > 8 ? ansi.paint(theme.muted, ansi.truncate(h.summary, room)) : '';
        return L(`${p}${summary}`);
      });
      if (hits.length > 40) lines.push(note(theme, `and ${hits.length - 40} more`));
      return { lines };
    },
  },

  /* ---------------- grep ---------------- */
  {
    name: 'grep',
    usage: 'grep [-i] <pattern>',
    desc: 'search file bodies, and names too',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const { flags, rest } = splitFlags(args);
      const needle = rest.join(' ').trim();
      if (needle === '') return { lines: [err(theme, 'usage: grep <pattern>')] };

      // Case-insensitive by default, because nobody greps a portfolio for case.
      const insensitive = !flags.has('s');
      const q = insensitive ? needle.toLowerCase() : needle;
      const w = outWidth(ctx);
      const lines: string[] = [];
      let hits = 0;

      for (const node of walk(ctx.root)) {
        if (node.kind === 'dir' || !node.body) continue;
        node.body.forEach((block, i) => {
          const text = blockText(block);
          if (text === '') return;
          const hay = insensitive ? text.toLowerCase() : text;
          if (!hay.includes(q)) return;
          hits++;
          if (hits > 30) return;
          // "path:block: " is the fixed part of the row; whatever is left is
          // the snippet's budget. Floored at 1 so a very narrow terminal
          // degrades to a stub instead of overflowing the row.
          const lead = ansi.width(node.path) + String(i + 1).length + 3;
          const room = Math.max(1, w - lead);
          const snippet = snippetAround(text, q, room, insensitive);
          lines.push(
            L(
              `${ansi.paint(theme.accent, node.path)}` +
                `${ansi.paint(theme.muted, `:${i + 1}: `)}` +
                highlight(snippet, needle, theme, insensitive),
            ),
          );
        });
      }

      // Nodes whose name or summary matched but whose body did not. search()
      // is the same index the sidebar filter uses, so the two agree.
      const byName = search(ctx.root, needle).filter((n) => !lines.some((l) => l.includes(n.path)));
      if (byName.length > 0) {
        if (lines.length > 0) lines.push(L(''));
        lines.push(note(theme, 'matched by name'));
        for (const n of byName.slice(0, 10)) {
          lines.push(L(`  ${ansi.paint(theme.dim, n.path)}`));
        }
      }

      if (lines.length === 0) return { lines: [note(theme, `grep: no match for '${needle}'`)] };
      if (hits > 30) lines.push(note(theme, `and ${hits - 30} more matches`));
      return { lines };
    },
  },

  /* ---------------- open ---------------- */
  {
    name: 'open',
    usage: 'open [path]',
    desc: 'open the web page behind a node',
    complete: (partial, ctx) => completePath(partial, ctx),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const arg = args[0] ?? ctx.state.open ?? '.';
      const path = normalizePath(ctx.state.cwd, arg);
      const node = resolvePath(ctx.root, path);

      if (!node) return { lines: [err(theme, `open: ${arg}: No such file or directory`)] };
      if (!node.href) {
        return { lines: [err(theme, `open: ${node.path}: no page behind this one`)] };
      }
      return {
        openUrl: node.href,
        lines: [
          L(
            `${ansi.paint(theme.muted, 'opening ')}` +
              `${ansi.underline(ansi.paint(theme.accent, node.href))}`,
          ),
        ],
      };
    },
  },

  /* ---------------- resume ---------------- */
  {
    name: 'resume',
    aliases: ['cv'],
    usage: 'resume',
    desc: 'the short version, on one screen',
    run: (_args, _raw, ctx) => {
      const node = findResumeNode(ctx.root);
      if (node) return { lines: renderFile(node, ctx), navigate: node.path };

      const { theme } = ctx;
      const w = outWidth(ctx);
      return {
        lines: [
          ...renderBlocks(RESUME_BODY, w, theme),
          L(''),
          note(theme, 'contact for the long version, or ask "why hire you"'),
        ],
      };
    },
  },

  /* ---------------- email ---------------- */
  {
    name: 'email',
    aliases: ['mail'],
    usage: 'email',
    desc: 'copy the address and open a draft',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      return {
        copy: SITE.email,
        openUrl: `mailto:${SITE.email}`,
        lines: [
          L(`${ansi.bold(ansi.paint(theme.accent2, SITE.email))}`),
          note(theme, 'copied to the clipboard. a draft should be opening.'),
        ],
      };
    },
  },

  /* ---------------- contact ---------------- */
  {
    name: 'contact',
    usage: 'contact',
    desc: 'every way to reach me',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      const rows: readonly [string, string][] = [
        ['email', SITE.email],
        ['github', SITE.github],
        ['linkedin', SITE.linkedin],
        ['twitter', SITE.twitter],
        ['site', SITE.url],
        ['based', `${SITE.location} (${SITE.timezone})`],
      ];
      const keyW = rows.reduce((n, [k]) => Math.max(n, ansi.width(k)), 0);
      return {
        lines: [
          ...rows.map(([k, v]) =>
            L(
              `${ansi.padEnd(ansi.paint(theme.muted, k), keyW + 2)}` +
                `${ansi.underline(ansi.paint(theme.accent, v))}`,
            ),
          ),
          L(''),
          note(theme, 'email copies the address for you'),
        ],
      };
    },
  },

  /* ---------------- whoami ---------------- */
  {
    name: 'whoami',
    usage: 'whoami',
    desc: 'the one-line answer',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      const w = outWidth(ctx);
      return {
        lines: [
          L(ansi.bold(ansi.paint(theme.fg, USER))),
          L(''),
          ...wrapPlain(theme, SITE.description, w, ''),
          L(''),
          note(theme, 'try: ask "why should I hire you as a founding engineer"'),
        ],
      };
    },
  },

  /* ---------------- ask ---------------- */
  {
    name: 'ask',
    aliases: ['chat', 'q'],
    usage: 'ask "<question>"',
    desc: 'ask about the work, answered in my words',
    complete: (partial) =>
      SUGGESTED_QUESTIONS.filter((q) => q.toLowerCase().startsWith(partial.toLowerCase())).map(
        (q) => `"${q}"`,
      ),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const question = args.join(' ').trim();
      if (question === '') {
        return {
          lines: [
            note(theme, 'ask a question. for example:'),
            ...SUGGESTED_QUESTIONS.slice(0, 5).map((q) =>
              L(`  ${ansi.paint(theme.muted, 'ask')} ${ansi.paint(theme.dim, `"${q}"`)}`),
            ),
          ],
        };
      }
      return { lines: renderAsk(question, ctx) };
    },
  },

  /* ---------------- neofetch ---------------- */
  {
    name: 'neofetch',
    aliases: ['fetch', 'screenfetch'],
    usage: 'neofetch',
    desc: 'the screenshot command',
    run: (_args, _raw, ctx) => ({ lines: neofetch(ctx) }),
  },

  /* ---------------- uname ---------------- */
  {
    name: 'uname',
    usage: 'uname [-a]',
    desc: 'what this box claims to be',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const { flags } = splitFlags(args);
      if (!flags.has('a')) return { lines: [body(theme, 'Portfolio')] };
      return {
        lines: [
          body(theme, `Portfolio ${HOST} 1.0.0 terminal-engine static x86_64 ${SHELL}`),
        ],
      };
    },
  },

  /* ---------------- date ---------------- */
  {
    name: 'date',
    usage: 'date',
    desc: 'my local time, which is probably not yours',
    run: (_args, _raw, ctx) => ({ lines: [body(ctx.theme, stamp(ctx.now))] }),
  },

  /* ---------------- uptime ---------------- */
  {
    name: 'uptime',
    usage: 'uptime',
    desc: 'time since the first line shipped for money',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      const rng = ansi.makeRng(seedOf(ctx));
      const load = [0, 1, 2].map(() => (0.3 + rng() * 1.1).toFixed(2)).join(', ');
      return {
        lines: [
          body(
            theme,
            ` ${clockText(ctx.now)}  up ${uptimeText(ctx.now)},  1 user,  load average: ${load}`,
          ),
        ],
      };
    },
  },

  /* ---------------- echo ---------------- */
  {
    name: 'echo',
    usage: 'echo <text>',
    desc: 'say it back',
    run: (args, _raw, ctx) => ({ lines: [body(ctx.theme, args.join(' '))] }),
  },

  /* ---------------- history ---------------- */
  {
    name: 'history',
    usage: 'history',
    desc: 'what you have typed so far',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      const items = ctx.state.history;
      if (items.length === 0) return { lines: [note(theme, 'nothing yet')] };
      const w = String(items.length).length + 2;
      return {
        lines: items.map((h, i) =>
          L(
            `${ansi.paint(theme.muted, ansi.padStart(String(i + 1), w))}  ` +
              `${ansi.paint(theme.fg, h)}`,
          ),
        ),
      };
    },
  },

  /* ---------------- clear ---------------- */
  {
    name: 'clear',
    aliases: ['cls'],
    usage: 'clear',
    desc: 'wipe the log',
    run: () => ({ clear: true }),
  },

  /* ---------------- theme ---------------- */
  {
    name: 'theme',
    usage: 'theme [name]',
    desc: 'list or switch palettes',
    complete: (partial) => themeNames().filter((n) => n.startsWith(partial)),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      if (args.length === 0) {
        const nameW = themeNames().reduce((n, t) => Math.max(n, ansi.width(t)), 0);
        const lines = themeNames().map((name) => {
          const t = THEMES[name];
          const current = name === ctx.state.themeName;
          const marker = current ? ansi.paint(theme.accent2, '*') : ' ';
          const label = ansi.padEnd(
            current ? ansi.bold(ansi.paint(theme.fg, name)) : ansi.paint(theme.dim, name),
            nameW + 2,
          );
          const chips = [t.bg, t.border, t.muted, t.dim, t.fg, t.accent, t.accent2, t.accent3]
            .map((h) => `${ansi.bgHex(h)}  `)
            .join('');
          return L(`${marker} ${label}${chips}`);
        });
        lines.push(L(''));
        lines.push(note(theme, 'theme <name> to switch'));
        return { lines };
      }

      const name = args[0].toLowerCase();
      if (!themeNames().includes(name)) {
        return {
          lines: [
            err(theme, `theme: unknown theme '${args[0]}'`),
            note(theme, `available: ${themeNames().join(', ')}`),
          ],
        };
      }
      return {
        patch: { themeName: name },
        lines: [note(theme, `theme set to ${name}`)],
      };
    },
  },

  /* ---------------- crt ---------------- */
  {
    name: 'crt',
    usage: 'crt [on|off]',
    desc: 'scanlines, bloom and a little barrel distortion',
    complete: (partial) => ['on', 'off'].filter((v) => v.startsWith(partial)),
    run: (args, _raw, ctx) => {
      const arg = (args[0] ?? '').toLowerCase();
      const next = arg === 'on' ? true : arg === 'off' ? false : !ctx.state.crt;
      return {
        patch: { crt: next },
        lines: [note(ctx.theme, `crt ${next ? 'on' : 'off'}`)],
      };
    },
  },

  /* ---------------- font ---------------- */
  {
    name: 'font',
    usage: 'font [small|normal|large]',
    desc: 'cell size, for the back of the room',
    complete: (partial) => FONT_SIZES.filter((v) => v.startsWith(partial)),
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const current = currentFont(ctx);
      const arg = (args[0] ?? '').toLowerCase();

      if (arg !== '' && !FONT_SIZES.includes(arg as FontSize)) {
        return {
          lines: [
            err(theme, `font: unknown size '${args[0]}'`),
            note(theme, `available: ${FONT_SIZES.join(', ')}`),
          ],
        };
      }
      const next: FontSize =
        arg === ''
          ? FONT_SIZES[(FONT_SIZES.indexOf(current) + 1) % FONT_SIZES.length]
          : (arg as FontSize);

      return {
        patch: { font: next },
        lines: [note(theme, `font ${next}`)],
      };
    },
  },

  /* ---------------- effects ---------------- */
  ...EFFECT_SPECS.map(
    (spec): Command => ({
      name: spec.id,
      usage: spec.id,
      desc: spec.desc,
      run: (_args, _raw, ctx) => startEffect(spec.id, ctx),
    }),
  ),

  {
    name: 'stop',
    aliases: ['halt'],
    usage: 'stop',
    desc: 'stop whatever is running',
    run: (_args, _raw, ctx) => ({
      effect: null,
      lines: ctx.state.effect ? [note(ctx.theme, `${ctx.state.effect} stopped`)] : [],
    }),
  },

  /* ---------------- exit ---------------- */
  {
    name: 'exit',
    aliases: ['logout', 'quit', 'q!'],
    usage: 'exit',
    desc: 'close the connection',
    run: () => ({ exit: true }),
  },

  /* ================= hidden ================= */

  /* ---------------- sudo ---------------- */
  {
    name: 'sudo',
    hidden: true,
    usage: 'sudo <command>',
    desc: 'elevate, in theory',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      if ((args[0] ?? '').toLowerCase() === 'hire') {
        return {
          openUrl: `mailto:${SITE.email}?subject=${encodeURIComponent('Founding engineer role')}`,
          lines: [
            L(ansi.paint(theme.accent2, 'Password: ')),
            L(''),
            body(theme, 'Permission granted.'),
            note(theme, 'a draft is open. I read everything, and reply to most of it.'),
          ],
        };
      }
      return {
        lines: [
          err(theme, `${USER} is not in the sudoers file.  This incident will be reported.`),
        ],
      };
    },
  },

  /* ---------------- vim ---------------- */
  {
    name: 'vim',
    hidden: true,
    aliases: ['vi', 'nvim'],
    usage: 'vim [file]',
    desc: 'a modal editor you would not be able to leave',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      return {
        lines: [
          err(theme, "E45: 'readonly' option is set (add ! to override)"),
          note(theme, 'and there is no way out of here either. type exit when you are ready.'),
        ],
      };
    },
  },

  /* ---------------- emacs ---------------- */
  {
    name: 'emacs',
    hidden: true,
    usage: 'emacs [file]',
    desc: 'an operating system in need of a good editor',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      return {
        lines: [
          err(theme, 'emacs: not installed. there was no room for an operating system inside another one.'),
          note(theme, 'you would not be able to leave that one either. C-x C-c, for the record.'),
        ],
      };
    },
  },

  /* ---------------- rm ---------------- */
  {
    name: 'rm',
    hidden: true,
    aliases: ['rmdir', 'mv', 'del'],
    usage: 'rm [-rf] <path>',
    desc: 'declines, politely',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const { rest } = splitFlags(args);
      const target = rest[0] ?? '/';
      if (target === '/' || target === '~') {
        return {
          lines: [
            err(theme, "rm: refusing to remove '/'"),
            // Read off the same clock as uptime so the joke never goes stale.
            note(theme, `${uptimeParts(ctx.now).years} years of work is in there.`),
          ],
        };
      }
      return {
        lines: [
          err(theme, `rm: ${target}: Operation not permitted`),
          note(theme, 'read-only, on purpose. it took a while to write.'),
        ],
      };
    },
  },

  /* ---------------- coffee ---------------- */
  {
    name: 'coffee',
    hidden: true,
    aliases: ['brew', 'tea'],
    usage: 'coffee',
    desc: 'brews nothing',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      return {
        lines: [
          L(ansi.bold(ansi.paint(theme.accent3, "HTTP/1.1 418 I'm a teapot"))),
          body(theme, `Server: ${HOST}`),
          body(theme, 'Content-Length: 45'),
          L(''),
          note(theme, 'the resulting entity body may be short and stout.'),
        ],
      };
    },
  },

  /* ---------------- ping ---------------- */
  {
    name: 'ping',
    hidden: true,
    usage: 'ping [host]',
    desc: 'four packets, all of them fine',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const host = args[0] ?? HOST;
      const rng = ansi.makeRng(seedOf(ctx));
      const times = [0, 1, 2, 3].map(() => 9 + rng() * 6);

      const lines: string[] = [
        body(theme, `PING ${host} (${IP}) 56(84) bytes of data.`),
        ...times.map((t, i) =>
          body(
            theme,
            `64 bytes from ${host} (${IP}): icmp_seq=${i + 1} ttl=57 time=${t.toFixed(1)} ms`,
          ),
        ),
        L(''),
        body(theme, `--- ${host} ping statistics ---`),
        body(theme, '4 packets transmitted, 4 received, 0% packet loss, time 3004ms'),
      ];

      const min = Math.min(...times);
      const max = Math.max(...times);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const mdev = Math.sqrt(times.reduce((a, t) => a + (t - avg) ** 2, 0) / times.length);
      lines.push(
        body(
          theme,
          `rtt min/avg/max/mdev = ${min.toFixed(3)}/${avg.toFixed(3)}/${max.toFixed(3)}/${mdev.toFixed(3)} ms`,
        ),
      );
      return { lines };
    },
  },

  /* ---------------- man ---------------- */
  {
    name: 'man',
    hidden: true,
    usage: 'man <command>',
    desc: 'no manual entries here',
    run: (args, _raw, ctx) => {
      const { theme } = ctx;
      const target = args[0] ?? 'man';
      return {
        lines: [
          body(theme, `No manual entry for ${target}`),
          note(theme, `try: help ${target}`),
        ],
      };
    },
  },

  /* ---------------- sl ---------------- */
  {
    name: 'sl',
    hidden: true,
    usage: 'sl',
    desc: 'you meant ls',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      const w = outWidth(ctx);
      if (w < TRAIN_WIDTH) {
        return {
          lines: [note(theme, 'sl: you meant ls. the train does not fit in this terminal.')],
        };
      }
      return {
        lines: [
          ...TRAIN.map((row, i) =>
            L(ansi.paint(i < 2 ? theme.muted : theme.accent, row)),
          ),
          L(''),
          note(theme, 'you meant ls. the train is the point.'),
        ],
      };
    },
  },

  /* ---------------- hire ---------------- */
  {
    name: 'hire',
    hidden: true,
    usage: 'hire',
    desc: 'the pitch, condensed',
    run: (_args, _raw, ctx) => {
      const { theme } = ctx;
      const w = outWidth(ctx);
      const pitch = QNA.find((q) => q.id === 'hire');
      const lines: string[] = [
        L(ansi.bold(ansi.paint(theme.accent, 'why me'))),
        L(''),
      ];
      if (pitch) lines.push(...renderMarkdown(pitch.answer, w, theme));
      lines.push(L(''));
      lines.push(
        L(
          `  ${ansi.paint(theme.muted, 'email    ')}` +
            `${ansi.underline(ansi.paint(theme.accent, SITE.email))}`,
        ),
      );
      lines.push(
        L(
          `  ${ansi.paint(theme.muted, 'linkedin ')}` +
            `${ansi.underline(ansi.paint(theme.accent, SITE.linkedin))}`,
        ),
      );
      lines.push(L(''));
      lines.push(note(theme, 'sudo hire mohith, if you are in a hurry.'));
      return { lines };
    },
  },
];

/* ------------------------------------------------------------------ *
 * Bits the table refers to before it is built
 * ------------------------------------------------------------------ */

const FONT_SIZES: readonly FontSize[] = ['small', 'normal', 'large'];

function currentFont(ctx: CommandCtx): FontSize {
  return ctx.state.font ?? 'normal';
}

/** The D51, standing still. Movement is what effects are for. */
const TRAIN: readonly string[] = [
  '      (@@) (  ) (@)  ( )  @@    ()    @     O     @      O',
  '   (   )',
  '      ====        ________                ___________',
  '  _D _|  |_______/        \\__I_I_____===__|_________|',
  '   |(_)---  |   H\\________/ |   |        =|___ ___|',
  '   /     |  |   H  |  |     |   |         ||_| |_||',
  '  |      |  |   H  |__--------------------| [___] |',
  '  | ________|___H__/__|_____/[][]~\\_______|       |',
  '  |/ |   |-----------I_____I [][] []  D   |=======|__',
  '__/ =| o |=-~~\\  /~~\\  /~~\\  /~~\\ ____Y___________|__',
  ' |/-=|___|=    ||    ||    ||    |_____/~\\___/',
  '  \\_/      \\__/  \\__/  \\__/  \\__/      \\_/',
];

const TRAIN_WIDTH = TRAIN.reduce((n, row) => Math.max(n, ansi.width(row)), 0);

/** Trim a long line down to a span around the first match. */
function snippetAround(text: string, q: string, room: number, insensitive: boolean): string {
  if (room <= 0) return '';
  const hay = insensitive ? text.toLowerCase() : text;
  const at = hay.indexOf(q);
  if (ansi.width(text) <= room || at < 0) return ansi.truncate(text, room, '');
  const start = Math.max(0, at - Math.floor(room / 3));
  // The leader only earns its three cells when there is room left for prose.
  const head = start > 0 && room > 6 ? '...' : '';
  return `${head}${ansi.truncate(text.slice(start), room - head.length, '')}`;
}

function highlight(text: string, needle: string, theme: Theme, insensitive: boolean): string {
  if (needle === '') return ansi.paint(theme.dim, text);
  const hay = insensitive ? text.toLowerCase() : text;
  const q = insensitive ? needle.toLowerCase() : needle;
  let out = '';
  let i = 0;
  for (;;) {
    const at = hay.indexOf(q, i);
    if (at < 0) {
      out += ansi.paint(theme.dim, text.slice(i));
      return out;
    }
    out += ansi.paint(theme.dim, text.slice(i, at));
    out += ansi.bold(ansi.paint(theme.accent3, text.slice(at, at + q.length)));
    i = at + q.length;
  }
}

/* ------------------------------------------------------------------ *
 * Lookup and dispatch
 * ------------------------------------------------------------------ */

function findCommand(name: string): Command | null {
  for (const cmd of COMMANDS) {
    if (cmd.name === name) return cmd;
    if (cmd.aliases?.includes(name)) return cmd;
  }
  return null;
}

function notFound(name: string, ctx: CommandCtx): CommandOutput {
  const { theme } = ctx;
  const lines = [err(theme, `zsh: command not found: ${name}`)];
  const guess = didYouMean(name);
  if (guess) {
    lines.push(
      L(
        `${ansi.paint(theme.muted, 'did you mean ')}` +
          `${ansi.bold(ansi.paint(theme.accent, guess))}` +
          `${ansi.paint(theme.muted, '?')}`,
      ),
    );
  } else {
    lines.push(note(theme, 'help lists everything that works'));
  }
  return { lines };
}

/**
 * The two invariants every log line has to hold, enforced once at the module
 * boundary rather than trusted at forty call sites: no line is wider than the
 * viewport, and every line closes its colour.
 *
 * The renderer would clip an over-wide entry itself, but doing it here means a
 * long path or a pasted URL is cut where the command knows the measure instead
 * of where the pane happens to end.
 */
function fitOutput(out: CommandOutput, ctx: CommandCtx): CommandOutput {
  const lines = out.lines;
  if (!lines || lines.length === 0) return out;

  const cols = viewCols(ctx);
  let changed = false;
  const fitted = lines.map((line) => {
    const cut = ansi.width(line) > cols ? ansi.truncate(line, cols) : line;
    const done = cut.endsWith(RESET) ? cut : `${cut}${RESET}`;
    if (done !== line) changed = true;
    return done;
  });
  return changed ? { ...out, lines: fitted } : out;
}

/**
 * Parse a raw prompt line and run it. An empty line is a no-op, exactly as a
 * shell would treat it.
 */
export function runCommand(raw: string, ctx: CommandCtx): CommandOutput {
  const trimmed = raw.trim();
  if (trimmed === '') return {};

  const tokens = tokenize(trimmed);
  const name = (tokens[0] ?? '').toLowerCase();
  if (name === '') return {};

  const cmd = findCommand(name);
  if (!cmd) return fitOutput(notFound(name, ctx), ctx);

  return fitOutput(cmd.run(tokens.slice(1), trimmed, ctx), ctx);
}

/* ------------------------------------------------------------------ *
 * Completion
 * ------------------------------------------------------------------ */

function commonPrefix(items: readonly string[]): string {
  if (items.length === 0) return '';
  let prefix = items[0];
  for (const item of items.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < item.length && prefix[i] === item[i]) i++;
    prefix = prefix.slice(0, i);
    if (prefix === '') break;
  }
  return prefix;
}

/**
 * Tab completion. Returns everything that matched so the caller can list it,
 * plus the line to swap in when there is something unambiguous to swap. A null
 * replacement means "show the list and leave the input alone".
 */
export function completeInput(
  raw: string,
  ctx: CommandCtx,
): { completions: string[]; replacement: string | null } {
  const tokens = tokenizeWithPos(raw);
  const atBoundary = raw === '' || /\s$/.test(raw);
  const active = atBoundary
    ? { text: '', start: raw.length, end: raw.length }
    : tokens[tokens.length - 1];
  const index = atBoundary ? tokens.length : tokens.length - 1;

  if (!active) return { completions: [], replacement: null };

  let completions: string[] = [];

  if (index === 0) {
    const partial = active.text.toLowerCase();
    completions = COMMANDS.filter((c) => !c.hidden && c.name.startsWith(partial)).map((c) => c.name);
  } else {
    const cmd = findCommand((tokens[0]?.text ?? '').toLowerCase());
    if (!cmd) return { completions: [], replacement: null };
    completions = cmd.complete ? cmd.complete(active.text, ctx) : completePath(active.text, ctx);
  }

  if (completions.length === 0) return { completions: [], replacement: null };

  const head = raw.slice(0, active.start);
  const build = (text: string, terminate: boolean): string =>
    `${head}${text}${terminate && !text.endsWith('/') ? ' ' : ''}`;

  if (completions.length === 1) {
    return { completions, replacement: build(completions[0], true) };
  }

  const shared = commonPrefix(completions);
  if (shared.length > active.text.length) {
    return { completions, replacement: build(shared, false) };
  }
  // Ambiguous and already at the shared prefix. List, and leave the input be.
  return { completions, replacement: null };
}
