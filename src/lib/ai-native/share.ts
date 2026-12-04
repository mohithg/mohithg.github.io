import { DIMENSIONS, type DimensionId } from './model';

const PATTERN = /^#?v1([0-9a]{6})$/;

export function encodeShare(dims: Record<DimensionId, number>): string {
  const chars = DIMENSIONS.map((d) => {
    const v = Math.min(10, Math.max(0, Math.round(dims[d.id] * 2)));
    return v.toString(36);
  });
  return 'v1' + chars.join('');
}

export function decodeShare(hash: string): Record<DimensionId, number> | null {
  const m = PATTERN.exec(hash);
  if (!m) return null;
  const out = {} as Record<DimensionId, number>;
  DIMENSIONS.forEach((d, i) => {
    out[d.id] = parseInt(m[1][i], 36) / 2;
  });
  return out;
}
