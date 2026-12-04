// Hexagon geometry for the six-dimension fingerprint. Plain ESM so both the
// React component and scripts/build-og.mjs can import it without a TS step.

const MAX = 5;

/**
 * Vertices of the fingerprint shape. First vertex at the top, clockwise.
 * @param {number[]} values six scores, 0 to 5
 * @param {number} radius radius at a score of 5
 * @param {number} cx
 * @param {number} cy
 * @returns {[number, number][]}
 */
export function hexPoints(values, radius, cx, cy) {
  return values.map((v, i) => {
    const r = (Math.max(0, Math.min(MAX, v)) / MAX) * radius;
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

/**
 * Closed SVG path through the fingerprint vertices.
 * @param {number[]} values
 * @param {number} radius
 * @param {number} cx
 * @param {number} cy
 * @returns {string}
 */
export function hexPath(values, radius, cx, cy) {
  const pts = hexPoints(values, radius, cx, cy);
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z';
}
