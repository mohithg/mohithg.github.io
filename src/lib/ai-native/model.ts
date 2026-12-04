import levels from './levels.json';

export type LevelId = 0 | 1 | 2 | 3 | 4 | 5;
export type DimensionId = 'knowledge' | 'gates' | 'parallelism' | 'autonomy' | 'reach' | 'control';

export interface Level {
  id: LevelId;
  name: string;
  line: string;
  hereIf: string;
  /** The barrier to the next level; null for L5. */
  wall: string | null;
}

export interface Dimension {
  id: DimensionId;
  name: string;
  blurb: string;
}

export const LEVELS: readonly Level[] = levels as Level[];

export const DIMENSIONS: readonly Dimension[] = [
  { id: 'knowledge', name: 'Knowledge', blurb: 'What agents know about your repo without being told.' },
  { id: 'gates', name: 'Gates', blurb: 'Checks outside the model that hold the quality line.' },
  { id: 'parallelism', name: 'Parallelism', blurb: 'How many tickets are in flight at once, and what it costs you to keep them moving.' },
  { id: 'autonomy', name: 'Autonomy', blurb: 'How far the work gets with nobody watching it.' },
  { id: 'reach', name: 'Reach', blurb: 'How much work beyond code agents handle.' },
  { id: 'control', name: 'Control', blurb: 'What agents may touch, and where a person decides.' },
];

const DIMENSION_IDS = new Set<string>(DIMENSIONS.map((d) => d.id));

/** The level a post in each dimension is a move toward. */
const DIMENSION_LEVEL: Record<DimensionId, LevelId> = {
  knowledge: 2,
  gates: 3,
  control: 3,
  parallelism: 4,
  autonomy: 4,
  reach: 5,
};

/** The dimension of a post: its first tag, when that tag is a dimension id. */
export function tagDimension(tags: readonly string[] | undefined): DimensionId | null {
  const first = tags?.[0];
  return first !== undefined && DIMENSION_IDS.has(first) ? (first as DimensionId) : null;
}

/** Level for a post's tags. Only the first tag counts. */
export function tagLevel(tags: readonly string[] | undefined): LevelId | null {
  const d = tagDimension(tags);
  return d === null ? null : DIMENSION_LEVEL[d];
}
