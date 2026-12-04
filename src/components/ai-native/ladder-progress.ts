// Scroll position to level, for the scroll ladder. Pure, no DOM.

// Within one panel's scroll span the scene rests on its level until the wall
// under the panel reaches the middle of the screen (RAMP_START), then grows
// into the next level and is fully there before the next panel takes over.
export const RAMP_START = 0.45;
export const RAMP_END = 0.9;

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * Level (0 to tops.length - 1, continuous) for a reading line `line` px from
 * the top of the document, given where each panel starts. A panel owns its
 * level from the moment its top reaches the line, so an anchor jump to a panel
 * lands exactly on that level.
 */
export function levelAt(line: number, tops: readonly number[]): number {
  const last = tops.length - 1;
  if (last < 0 || line <= tops[0]) return 0;
  if (line >= tops[last]) return last;
  let k = 0;
  while (k < last - 1 && line >= tops[k + 1]) k++;
  const f = (line - tops[k]) / Math.max(1, tops[k + 1] - tops[k]);
  return k + smooth(clamp01((f - RAMP_START) / (RAMP_END - RAMP_START)));
}
