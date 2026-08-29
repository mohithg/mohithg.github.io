/**
 * The single-shot card printed by `curl mohithg.com`.
 *
 * Rendered at build time into /curl.txt and /curl.plain.txt, which is the whole
 * point: the Cloudflare Worker in worker/curl.js only sniffs a User-Agent and
 * hands back a static asset, so layout logic lives in exactly one place and the
 * edge stays trivially cacheable.
 *
 * Every value comes out of the same FsNode tree the interactive terminal
 * browses, so the card cannot drift from /terminal. Nodes are found by candidate
 * path and bodies are reduced by shape (lead, list, outline) rather than by
 * index, so content is free to move without breaking the card.
 *
 * Colour discipline differs from the TUI on purpose. The TUI paints onto its own
 * known background; this lands in someone else's terminal, which may be light.
 * So body text keeps the reader's default foreground and only mid-tone accents
 * are painted.
 */

import * as ansi from './ansi';
import { renderBanner, bannerPlain } from './banner';
import { DEFAULT_THEME, themeByName } from './theme';
import { listDir, resolvePath, walk } from './fs';
import { SITE } from '../lib/site';
import type { Block, Body, FsNode, Theme } from './types';

export type CardOptions = {
  /** False emits zero escape sequences, for pipes, files and less. */
  color: boolean;
  /** Defaults to 76, which leaves margin inside an 80-column terminal. */
  cols?: number;
  theme?: Theme;
};

const DEFAULT_COLS = 76;
/** Below this the boxes stop being boxes and the banner stops fitting. */
const MIN_COLS = 44;
/** Nothing is a terminal this wide. A ceiling keeps a bad COLUMNS from asking
 *  for a megabyte of padding. */
const MAX_COLS = 400;

const BULLET = '·';

/** How many essays the WRITING box lists before it starts counting. */
const WRITING_ENTRIES = 4;

/* ------------------------------------------------------------------ *
 * Ink
 * ------------------------------------------------------------------ */

type Pen = {
  ink: (hex: string, s: string) => string;
  strong: (s: string) => string;
  faint: (s: string) => string;
  /** Appended to every line so colour never bleeds into the next row. */
  eol: string;
};

const makePen = (color: boolean): Pen =>
  color
    ? { ink: ansi.paint, strong: ansi.bold, faint: ansi.dim, eol: ansi.RESET }
    : { ink: (_hex, s) => s, strong: (s) => s, faint: (s) => s, eol: '' };

/**
 * Truncation cuts a string wherever the column runs out, which can land between
 * an opening SGR and its closer. Anything drawn after that on the same row (a
 * box border, the padding, the next cell) would inherit the colour. So whenever
 * a cut actually happened, close the state behind it.
 */
const clip = (s: string, w: number, pen: Pen): string =>
  ansi.width(s) <= w ? s : ansi.truncate(s, w) + pen.eol;

/** Exactly `w` columns, with the same guarantee as clip when it has to cut. */
const fit = (s: string, w: number, pen: Pen): string => ansi.padEnd(clip(s, w, pen), w);

/* ------------------------------------------------------------------ *
 * Blocks
 * ------------------------------------------------------------------ */

function renderBlock(b: Block, w: number, pen: Pen, theme: Theme, keyW: number): string[] {
  switch (b.t) {
    case 'h':
      return ansi
        .wrap(b.text, w)
        .map((l) => pen.strong(pen.ink(b.level === 1 ? theme.accent : theme.accent2, l)));

    case 'p':
      // Deliberately unpainted: the reader's own foreground is the only colour
      // guaranteed to be legible against the reader's own background.
      return ansi.wrap(b.text, w);

    case 'li':
      return ansi
        .wrap(b.text, Math.max(1, w - 2))
        .map((l, i) => (i === 0 ? `${pen.ink(theme.accent2, BULLET)} ${l}` : `  ${l}`));

    case 'kv': {
      // exact(), not padEnd(): a key longer than the column has to be cut or the
      // whole table shears one row to the right.
      const rest = Math.max(1, w - keyW - 2);
      return ansi
        .wrap(b.v, rest)
        .map((l, i) =>
          i === 0 ? `${pen.faint(ansi.exact(b.k, keyW))}  ${l}` : `${' '.repeat(keyW + 2)}${l}`,
        );
    }

    case 'metric':
      return [clip(`${pen.strong(pen.ink(theme.accent, b.value))} ${pen.faint(b.label)}`, w, pen)];

    case 'tags':
      return ansi.wrap(b.items.join(` ${BULLET} `), w).map((l) => pen.faint(l));

    case 'link':
      return [clip(`${b.label}  ${pen.ink(theme.accent, prettyHref(b.href))}`, w, pen)];

    case 'code':
      return ansi.wrap(b.text, Math.max(1, w - 2)).map((l) => `  ${pen.ink(theme.muted, l)}`);

    case 'quote':
      return ansi
        .wrap(b.text, Math.max(1, w - 2))
        .map((l) => `${pen.ink(theme.accent, ansi.BOX.v)} ${pen.faint(l)}`);

    case 'rule':
      return [pen.ink(theme.muted, ansi.BOX.h.repeat(w))];

    case 'blank':
      return [''];

    default:
      return [];
  }
}

function blockLines(body: Body, w: number, pen: Pen, theme: Theme): string[] {
  // Key columns align across the whole body, not per block, so a run of kv
  // pairs reads as a table.
  const keyW = Math.min(
    14,
    body.reduce((m, b) => (b.t === 'kv' ? Math.max(m, ansi.width(b.k)) : m), 0),
  );
  const out: string[] = [];
  for (const b of body) out.push(...renderBlock(b, w, pen, theme, keyW));
  return out;
}

/* ------------------------------------------------------------------ *
 * Reducing a body to card size
 * ------------------------------------------------------------------ */

/** Index of the first block that is neither chrome nor a title. */
function contentStart(body: Body): number {
  let i = 0;
  while (i < body.length && (body[i].t === 'h' || body[i].t === 'blank' || body[i].t === 'rule')) i += 1;
  return i;
}

/** The lead: everything before the document's first subsection. */
function leadBlocks(body: Body): Body {
  const rest = body.slice(contentStart(body));
  const end = rest.findIndex((b) => b.t === 'h' && b.level === 2);
  return end === -1 ? rest : rest.slice(0, end);
}

/** A body that already carries a compact list renders as that list. */
function listBlocks(body: Body): Body {
  return body.filter((b) => b.t === 'li');
}

const headingCount = (body: Body): number =>
  body.filter((b) => b.t === 'h' && b.level === 2).length;

/**
 * Section headings with the first line of what follows each one. A long
 * document collapses to its table of contents, which is the right shape for a
 * card: enough to know what is there, not enough to be a wall.
 */
function outlineLines(body: Body, w: number, pen: Pen, theme: Theme, limit: number): string[] {
  const out: string[] = [];

  // Each entry is a heading plus up to two wrapped lines, so the budget is
  // three rows per entry. At two it stopped after four of six surfaces.
  for (let i = 0; i < body.length && out.length < limit * 3; i += 1) {
    const head = body[i];
    if (head.t !== 'h' || head.level !== 2) continue;
    out.push(clip(`${pen.ink(theme.accent2, BULLET)} ${pen.strong(head.text)}`, w, pen));

    // Only look as far as the next heading, so a section with no prose does not
    // borrow the next section's.
    for (let j = i + 1; j < body.length; j += 1) {
      const b = body[j];
      if (b.t === 'h') break;
      if (b.t === 'p' || b.t === 'li') {
        // Wrap to two lines rather than truncating. A blurb ending "around s…"
        // reads like a rendering bug, not like an editorial decision.
        const inner = Math.max(1, w - 2);
        const wrapped = ansi.wrap(b.text, inner).slice(0, 2);
        const full = ansi.wrap(b.text, inner);
        if (full.length > 2 && wrapped.length === 2) {
          wrapped[1] = ansi.truncate(`${wrapped[1]} …`, inner);
        }
        for (const line of wrapped) out.push(`  ${pen.faint(line)}`);
        break;
      }
    }
  }
  return out;
}

/** Directory children as a compact list: title, then a clipped summary. */
function listingLines(node: FsNode, w: number, pen: Pen, theme: Theme, entries: number, summary: number): string[] {
  const out: string[] = [];

  for (const kid of listDir(node).slice(0, entries)) {
    if (out.length > 0) out.push('');
    out.push(clip(`${pen.ink(theme.accent2, BULLET)} ${pen.strong(kid.title ?? kid.name)}`, w, pen));
    if (kid.summary) {
      const inner = Math.max(1, w - 2);
      const wrapped = ansi.wrap(kid.summary, inner);
      const kept = wrapped.slice(0, summary);
      // Say that the sentence was cut, rather than just stopping mid-thought.
      if (wrapped.length > summary && kept.length > 0) {
        kept[kept.length - 1] = ansi.truncate(`${kept[kept.length - 1]} …`, inner);
      }
      for (const l of kept) out.push(`  ${pen.faint(l)}`);
    }
  }
  return out;
}

const trimBlank = (lines: readonly string[]): string[] => {
  let end = lines.length;
  while (end > 0 && ansi.stripAnsi(lines[end - 1]).trim() === '') end -= 1;
  let start = 0;
  while (start < end && ansi.stripAnsi(lines[start]).trim() === '') start += 1;
  return lines.slice(start, end);
};

type Shape = 'lead' | 'list' | 'outline' | 'listing';

type SectionSpec = {
  /** Tried in order; the first path that exists wins. */
  paths: readonly string[];
  shape: Shape;
  /** Hard ceiling on emitted lines. */
  lines: number;
  entries?: number;
  summary?: number;
};

/**
 * Render one section. A directory always lists its children; a file is reduced
 * by the requested shape, falling back through the other shapes when the body
 * does not have that shape available.
 */
function section(root: FsNode, spec: SectionSpec, w: number, pen: Pen, theme: Theme): string[] {
  const node = firstNode(root, spec.paths);
  if (!node) return [];

  const entries = spec.entries ?? 4;
  const summary = spec.summary ?? 1;

  if (node.kind === 'dir') {
    return trimBlank(listingLines(node, w, pen, theme, entries, summary)).slice(0, spec.lines);
  }

  const body = node.body ?? [];
  const attempts: Shape[] = [spec.shape, 'outline', 'list', 'lead'];

  for (const shape of attempts) {
    let lines: string[] = [];
    if (shape === 'outline' && headingCount(body) >= 3) {
      lines = outlineLines(body, w, pen, theme, entries);
    } else if (shape === 'list') {
      const items = listBlocks(body).slice(0, entries + 2);
      if (items.length >= 2) lines = blockLines(items, w, pen, theme);
    } else if (shape === 'lead') {
      lines = blockLines(leadBlocks(body), w, pen, theme);
    }
    const trimmed = trimBlank(lines);
    if (trimmed.length > 0) return trimmed.slice(0, spec.lines);
  }
  return trimBlank(blockLines(body, w, pen, theme)).slice(0, spec.lines);
}

/* ------------------------------------------------------------------ *
 * Links
 * ------------------------------------------------------------------ */

/** Absolute, so a copied line is still useful outside a browser. */
function absolutize(href: string): string | null {
  if (/^(?:https?:|mailto:)/i.test(href)) return href;
  if (href.startsWith('/')) return `${SITE.url}${href}`;
  return null;
}

/** Scheme and www are noise in a 76-column card. */
function prettyHref(href: string): string {
  return href
    .replace(/^https?:\/\//i, '')
    .replace(/^mailto:/i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');
}

/**
 * A short key for the left column. The tree's own label wins when it reads as a
 * word; when it is the URL or the address itself, the host supplies the key so
 * the row does not say the same thing twice.
 */
function linkKey(label: string, href: string): string {
  if (label && !/[@.]|:\/\//.test(label)) return label.toLowerCase();
  if (/^mailto:/i.test(href)) return 'email';
  const host = prettyHref(href).split('/')[0];
  const name = host.split('.')[0];
  return name === SITE.domain.split('.')[0] ? 'web' : name;
}

const LINK_PATHS = ['/contact.md', '/links.md', '/links', '/contact'] as const;

/** Every outbound link the tree carries, deduped, source of truth first. */
function collectLinks(root: FsNode): Array<{ key: string; href: string }> {
  const seen = new Set<string>();
  const out: Array<{ key: string; href: string }> = [];

  const add = (label: string, href: string): void => {
    const abs = absolutize(href);
    if (!abs || seen.has(abs)) return;
    seen.add(abs);
    out.push({ key: linkKey(label, abs), href: prettyHref(abs) });
  };

  const node = firstNode(root, LINK_PATHS);
  for (const b of node?.body ?? []) if (b.t === 'link') add(b.label, b.href);
  for (const n of walk(root)) if (n.kind === 'link' && n.href) add(n.title ?? n.name, n.href);

  if (out.length > 0) return out;

  // A card with no way to reach anyone is worse than one that falls back to the
  // canonical constants.
  add('web', SITE.url);
  add('github', SITE.github);
  add('linkedin', SITE.linkedin);
  add('email', `mailto:${SITE.email}`);
  return out;
}

function linkRows(root: FsNode, w: number, pen: Pen, theme: Theme): string[] {
  const links = collectLinks(root).slice(0, 7);
  const keyW = Math.min(
    12,
    links.reduce((m, l) => Math.max(m, ansi.width(l.key)), 0),
  );
  return links.map((l) =>
    clip(`${pen.faint(ansi.exact(l.key, keyW))}  ${pen.ink(theme.accent, l.href)}`, w, pen),
  );
}

/* ------------------------------------------------------------------ *
 * Chrome
 * ------------------------------------------------------------------ */

/** First candidate path that actually exists in the tree. */
function firstNode(root: FsNode, paths: readonly string[]): FsNode | null {
  for (const p of paths) {
    const node = resolvePath(root, p);
    if (node) return node;
  }
  return null;
}

function box(title: string, content: readonly string[], w: number, pen: Pen, theme: Theme): string[] {
  const inner = Math.max(1, w - 4);
  const rule = (n: number): string => ansi.BOX.h.repeat(Math.max(0, n));
  const side = pen.ink(theme.muted, ansi.BOX.v);

  // The corners and the closing rule are load-bearing, so the title yields
  // first. Six cells go to "┌─ " plus " ┐" plus one rule cell.
  const label = ansi.truncate(title, Math.max(1, w - 6), '');

  const top =
    pen.ink(theme.muted, `${ansi.BOX.tl}${ansi.BOX.h}`) +
    ` ${pen.strong(pen.ink(theme.accent, label))} ` +
    pen.ink(theme.muted, `${rule(w - 5 - ansi.width(label))}${ansi.BOX.tr}`);

  return [
    top,
    ...content.map((l) => `${side} ${fit(l, inner, pen)} ${side}`),
    pen.ink(theme.muted, `${ansi.BOX.bl}${rule(w - 2)}${ansi.BOX.br}`),
  ];
}

/** Block letters when they fit, hash art when they do not, a name when neither. */
function heading(cols: number, theme: Theme, color: boolean, pen: Pen): string[] {
  const text = SITE.name.toUpperCase();

  if (color) {
    const block = renderBanner(text, { cols, theme });
    if (block.length > 0) return block;
  } else {
    // bannerPlain right-trims each row, so the block has to be centred as a
    // block. Centring row by row would shear the letterforms.
    const art = bannerPlain(text);
    const artW = art.reduce((m, l) => Math.max(m, ansi.width(l)), 0);
    if (art.length > 0 && artW <= cols) {
      const lead = ' '.repeat(Math.floor((cols - artW) / 2));
      return art.map((l) => lead + l);
    }
  }
  return [ansi.center(pen.strong(text), cols)];
}

/** Where he is, taken from whichever document states it. */
function whereLine(root: FsNode): string {
  for (const path of ['/contact.md', '/about.md', '/resume.md']) {
    const node = resolvePath(root, path);
    for (const b of node?.body ?? []) {
      if (b.t === 'kv' && /^(based|location)$/i.test(b.k)) return b.v;
    }
  }
  return SITE.location;
}

/* ------------------------------------------------------------------ *
 * Card
 * ------------------------------------------------------------------ */

export function renderCard(root: FsNode, opts: CardOptions): string {
  // COLUMNS arrives from the outside world, so it can be absent, fractional or
  // not a number at all. Anything non-finite falls back rather than poisoning
  // every repeat() and padEnd() downstream with NaN.
  const asked = Math.floor(opts.cols ?? DEFAULT_COLS);
  const cols = Number.isFinite(asked)
    ? Math.min(MAX_COLS, Math.max(MIN_COLS, asked))
    : DEFAULT_COLS;
  const theme = opts.theme ?? themeByName(DEFAULT_THEME);
  const pen = makePen(opts.color);
  const inner = cols - 4;

  const out: string[] = [''];
  out.push(...heading(cols, theme, opts.color, pen));
  out.push('');
  for (const l of ansi.wrap(SITE.tagline, cols - 4)) out.push(ansi.center(l, cols));
  out.push(ansi.center(pen.faint(whereLine(root)), cols));
  out.push('');

  const sections: Array<[string, SectionSpec]> = [
    [
      'ABOUT',
      { paths: ['/about.md', '/about', '/README.md', '/whoami.md'], shape: 'lead', lines: 10 },
    ],
    [
      'EXPERIENCE',
      {
        paths: ['/resume.md', '/experience.md', '/career.md', '/experience', '/work'],
        shape: 'list',
        lines: 10,
        entries: 6,
        summary: 1,
      },
    ],
    [
      'WHAT I BUILD',
      {
        paths: ['/stack.md', '/build.md', '/what-i-build.md', '/build', '/skills.md'],
        shape: 'outline',
        // 6 entries at up to 3 lines each. Too small a cap silently drops the
        // last surfaces rather than shortening them.
        lines: 18,
        entries: 6,
      },
    ],
  ];

  for (const [title, spec] of sections) {
    const lines = section(root, spec, inner, pen, theme);
    if (lines.length > 0) out.push(...box(title, lines, cols, pen, theme), '');
  }

  const writingNode = firstNode(root, ['/writing', '/writing.md', '/blog']);
  const writing = section(
    root,
    {
      paths: ['/writing', '/writing.md', '/blog'],
      shape: 'listing',
      // 4 entries at title plus 2 summary lines, with a blank between them.
      lines: 16,
      entries: WRITING_ENTRIES,
      summary: 2,
    },
    inner,
    pen,
    theme,
  );
  if (writing.length > 0) {
    const total = writingNode?.kind === 'dir' ? listDir(writingNode).length : 0;
    // Counted off what was actually listed, so the number cannot drift from
    // WRITING_ENTRIES or claim "0 more".
    const shown = Math.min(WRITING_ENTRIES, total);
    // The rows above are topics, not essays. Counting the essays underneath
    // them is the number a reader actually wants, and it comes from the tree
    // so it cannot drift.
    const essays = writingNode?.kind === 'dir'
      ? listDir(writingNode).reduce((n, pillar) => n + listDir(pillar).length, 0)
      : 0;
    if (total > shown || essays > 0) {
      writing.push('');
      const more = total > shown ? `${total - shown} more topics. ` : '';
      writing.push(
        pen.faint(`${more}${essays} essays at `) +
          pen.ink(theme.accent, `${SITE.domain}/writing`),
      );
    }
    out.push(...box('WRITING', writing, cols, pen, theme), '');
  }

  out.push(...box('LINKS', linkRows(root, inner, pen, theme), cols, pen, theme));
  out.push('');

  // The growth loop. It earns its place by saying what is actually there and
  // then getting out of the way.
  out.push(pen.ink(theme.muted, ansi.BOX.h.repeat(cols)));
  out.push('');
  for (const l of ansi.wrap(
    'This one is a printout. The interactive one has a filesystem you can cd into, a prompt that answers questions about my work, and a screen you can set on fire.',
    cols - 4,
  )) {
    out.push(`  ${l}`);
  }
  out.push('');
  out.push(`  ${pen.strong(pen.ink(theme.accent, `${SITE.url}/terminal`))}`);
  if (opts.color) {
    out.push('');
    out.push(`  ${pen.faint(`no color: curl ${SITE.domain}/curl.plain.txt`)}`);
  }
  out.push('');

  return `${out.map((l) => ansi.exact(l, cols) + pen.eol).join('\n')}\n`;
}
