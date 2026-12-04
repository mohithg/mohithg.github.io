// Headline wrapping for the level share cards. Plain ESM, no side effects,
// so scripts/build-og.mjs and the tests can both import it.

// Level cards use a 60px bold headline: about 28px per glyph on average.
// The text column runs from x=80 to about x=760 (680px), so 22 chars is the budget.
export const LEVEL_MAX_CHARS = 22;
export const LEVEL_MAX_BODY_LINES = 3;

/** First clause of a level line, with a closing period. */
export function firstClause(text) {
  return text.split(/[,:.]/)[0].trim() + '.';
}

/** Greedy word wrap to at most `max` chars per line. */
export function wrapLines(text, max = LEVEL_MAX_CHARS) {
  const lines = [];
  let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur + ' ' + w).length > max) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cur ? cur + ' ' + w : w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Headline lines for a level card: title, then the wrapped first clause. */
export function levelHeadline(lv) {
  return [`L${lv.id} · ${lv.name}.`, ...wrapLines(firstClause(lv.line))];
}
