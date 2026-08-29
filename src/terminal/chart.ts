/**
 * Data graphics for the terminal.
 *
 * Two charts, both driven by real values rather than decoration: a gantt of the
 * career, and horizontal bars for anything countable. They render at a given
 * width, in colour or as plain text, and every returned line is exactly that
 * width so they drop into a box or a pane without further fitting.
 *
 * Bars are painted with background-coloured spaces (see the note in ansi.ts),
 * which is why they have no seams between cells at any font.
 */

import * as ansi from './ansi';
import type { Theme } from './types';

/** Colour and emphasis, supplied by the caller so plain mode emits no escapes. */
export type ChartPen = {
  ink: (hex: string, s: string) => string;
  strong: (s: string) => string;
  faint: (s: string) => string;
  /** A solid run of `cells` columns in `hex`. */
  fill: (hex: string, cells: number) => string;
};

export const colorPen = (): ChartPen => ({
  ink: ansi.paint,
  strong: ansi.bold,
  faint: ansi.dim,
  fill: (hex, cells) => (cells > 0 ? ansi.fill(hex, ' '.repeat(cells)) : ''),
});

export const plainPen = (): ChartPen => ({
  ink: (_hex, s) => s,
  strong: (s) => s,
  faint: (s) => s,
  // No escapes available, so the bar has to be made of glyphs instead.
  fill: (_hex, cells) => (cells > 0 ? '█'.repeat(cells) : ''),
});

/* ------------------------------------------------------------------ *
 * Months
 * ------------------------------------------------------------------ */

/** 'YYYY-MM' to a month index. Anything unparseable sorts to zero. */
function months(ym: string): number {
  const m = /^(\d{4})-(\d{2})/.exec(ym);
  if (!m) return 0;
  return Number(m[1]) * 12 + (Number(m[2]) - 1);
}

const yearOf = (mi: number): number => Math.floor(mi / 12);

/* ------------------------------------------------------------------ *
 * Timeline
 * ------------------------------------------------------------------ */

export type Span = {
  label: string;
  /** 'YYYY-MM'. */
  start: string;
  /** 'YYYY-MM', or 'present'. */
  end: string;
  color: string;
  /** Drawn brighter, for the chapters worth the reader's eye. */
  emphasis?: boolean;
};

export type TimelineOptions = {
  /** Total columns the chart may occupy. */
  width: number;
  pen: ChartPen;
  theme: Theme;
  /** 'YYYY-MM' for today, injected so the chart stays a pure function. */
  now: string;
  /** Years between axis labels. */
  tick?: number;
};

/**
 * A gantt of overlapping spans, oldest last, with a year axis above.
 *
 * Reads as the shape of a career in one glance: how long each chapter ran, what
 * overlapped what, and which one is still going.
 */
export function timeline(spans: readonly Span[], opts: TimelineOptions): string[] {
  const { pen, theme, width } = opts;
  if (spans.length === 0 || width < 24) return [];

  const nowM = months(opts.now);
  const endOf = (s: Span): number => (s.end === 'present' ? nowM : months(s.end));

  const first = Math.min(...spans.map((s) => months(s.start)));
  const last = Math.max(...spans.map(endOf), nowM);

  // Snap the axis to whole years so the ticks land on round numbers.
  const startY = yearOf(first);
  const endY = yearOf(last);
  const from = startY * 12;
  const span = Math.max(1, (endY + 1) * 12 - from);

  const labelW = Math.min(
    16,
    Math.max(...spans.map((s) => ansi.width(s.label))),
  );
  const gap = 2;
  const barW = width - labelW - gap;
  if (barW < 12) return [];

  const col = (mi: number): number =>
    Math.max(0, Math.min(barW, Math.round(((mi - from) / span) * barW)));

  const out: string[] = [];

  /* axis */
  const tick = opts.tick ?? (barW / Math.max(1, endY - startY + 1) >= 9 ? 1 : 2);
  const axis = new Array<string>(barW).fill(' ');
  for (let y = startY; y <= endY; y += tick) {
    const at = col(y * 12);
    const text = String(y);
    // Keep the label inside the chart rather than letting it run off the end.
    const put = Math.min(at, barW - text.length);
    if (put < 0) continue;
    for (let i = 0; i < text.length; i += 1) axis[put + i] = text[i];
  }
  out.push(`${' '.repeat(labelW + gap)}${pen.faint(axis.join(''))}`);

  /* rows */
  for (const s of spans) {
    const a = col(months(s.start));
    const b = col(endOf(s));
    const len = Math.max(1, Math.min(barW - a, b - a));
    const label = ansi.padStart(ansi.truncate(s.label, labelW, ''), labelW);
    const lead = ' '.repeat(a);
    const bar = pen.fill(s.color, len);
    const trail = ' '.repeat(Math.max(0, barW - a - len));
    const name = s.emphasis ? pen.strong(pen.ink(theme.fg, label)) : pen.faint(label);
    out.push(`${name}${' '.repeat(gap)}${lead}${bar}${trail}`);
  }

  return out.map((l) => ansi.exact(l, width));
}

/* ------------------------------------------------------------------ *
 * Bars
 * ------------------------------------------------------------------ */

export type BarRow = {
  label: string;
  value: number;
  color: string;
};

export type BarsOptions = {
  width: number;
  pen: ChartPen;
  theme: Theme;
  /** Longest label allowed before truncation. */
  labelW?: number;
  /** Scale against this instead of the largest row. */
  max?: number;
};

/** Horizontal bars with the count printed at the end of each. */
export function bars(rows: readonly BarRow[], opts: BarsOptions): string[] {
  const { pen, width } = opts;
  if (rows.length === 0 || width < 20) return [];

  const labelW = Math.min(
    opts.labelW ?? 24,
    Math.max(...rows.map((r) => ansi.width(r.label))),
  );
  const valueW = Math.max(...rows.map((r) => String(r.value).length));
  const gap = 2;
  const barW = width - labelW - gap - valueW - 1;
  if (barW < 6) return [];

  const max = Math.max(1, opts.max ?? Math.max(...rows.map((r) => r.value)));

  return rows.map((r) => {
    // Any non-zero count gets at least one cell, so a small row is visible
    // rather than reading as nothing at all.
    const len = r.value <= 0 ? 0 : Math.max(1, Math.round((r.value / max) * barW));
    const label = ansi.padEnd(ansi.truncate(r.label, labelW, '…'), labelW);
    const bar = pen.fill(r.color, len);
    const pad = ' '.repeat(Math.max(0, barW - len));
    const value = ansi.padStart(String(r.value), valueW);
    return ansi.exact(
      `${pen.faint(label)}${' '.repeat(gap)}${bar}${pad} ${pen.ink(r.color, value)}`,
      width,
    );
  });
}

/** A compact key for the timeline colours. */
export function legend(
  items: readonly { label: string; color: string }[],
  opts: { width: number; pen: ChartPen },
): string[] {
  const { pen, width } = opts;
  const parts = items.map((i) => `${pen.fill(i.color, 2)} ${pen.faint(i.label)}`);
  return [ansi.exact(parts.join('   '), width)];
}
