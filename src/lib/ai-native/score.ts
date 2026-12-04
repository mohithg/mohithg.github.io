import { DIMENSIONS, type DimensionId, type LevelId } from './model';

export interface Result {
  overall: LevelId;
  dims: Record<DimensionId, number>;
  cappedBy: DimensionId | null;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function scoreAnswers(
  answers: Readonly<Record<string, LevelId>>,
  questions: readonly { id: string; dimension: DimensionId }[],
): Result {
  const sums = {} as Record<DimensionId, { sum: number; n: number }>;
  for (const d of DIMENSIONS) sums[d.id] = { sum: 0, n: 0 };
  for (const q of questions) {
    const a = answers[q.id];
    if (a === undefined) continue;
    sums[q.dimension].sum += a;
    sums[q.dimension].n += 1;
  }
  const dims = {} as Record<DimensionId, number>;
  for (const d of DIMENSIONS) {
    const { sum, n } = sums[d.id];
    dims[d.id] = n ? round1(sum / n) : 0;
  }
  return resultFromDims(dims);
}

/** Level and cap from six dimension scores: the same rule scoreAnswers applies. */
export function resultFromDims(dims: Record<DimensionId, number>): Result {
  const scores = DIMENSIONS.map((d) => dims[d.id]);
  const base = Math.floor(scores.reduce((a, b) => a + b, 0) / scores.length);
  let weakest = DIMENSIONS[0].id;
  for (const d of DIMENSIONS) if (dims[d.id] < dims[weakest]) weakest = d.id;
  const cap = Math.floor(dims[weakest]) + 1;
  const overall = Math.min(base, cap, 5) as LevelId;
  return { overall, dims, cappedBy: cap < base ? weakest : null };
}
