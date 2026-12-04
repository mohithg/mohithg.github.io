import { motion, useReducedMotion } from 'motion/react';
import { useId } from 'react';
import { DIMENSIONS, type DimensionId } from '../../lib/ai-native/model';
import { hexPath, hexPoints } from '../../lib/ai-native/fingerprint.mjs';

type Props = {
  dims: Record<DimensionId, number>;
  size?: number;
  animate?: boolean;
};

const VIEW = 480;
const C = VIEW / 2;
const R = 110; // radius of the L5 ring
const LABEL_R = R + 36;
const RINGS = [1, 2, 3, 4, 5];

export default function Fingerprint({ dims, size = 320, animate = false }: Props) {
  const reduce = useReducedMotion();
  const uid = useId().replace(/:/g, '');
  const live = animate && !reduce;
  const values = DIMENSIONS.map((d) => dims[d.id] ?? 0);
  const pts = hexPoints(values, R, C, C);
  const shape = hexPath(values, R, C, C);
  const label = `Fingerprint: ${DIMENSIONS.map((d, i) => `${d.name} ${values[i]}`).join(', ')}`;
  const grad = `fp-grad-${uid}`;
  const glow = `fp-glow-${uid}`;

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      className="max-w-full h-auto"
    >
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#00E5A0" />
          <stop offset="1" stopColor="#7C5CFF" />
        </linearGradient>
        <filter id={glow} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {RINGS.map((n) => (
        <path
          key={n}
          d={hexPath([n, n, n, n, n, n], R, C, C)}
          fill="none"
          stroke="#F5F5F0"
          strokeOpacity={n === 5 ? 0.18 : 0.09}
          strokeWidth={1}
        />
      ))}
      {hexPoints([5, 5, 5, 5, 5, 5], R, C, C).map(([x, y], i) => (
        <line key={i} x1={C} y1={C} x2={x} y2={y} stroke="#F5F5F0" strokeOpacity={0.09} />
      ))}

      <motion.g
        style={{ transformOrigin: `${C}px ${C}px`, transformBox: 'view-box' }}
        initial={live ? { scale: 0, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 90, damping: 16 }}
      >
        <path d={shape} fill={`url(#${grad})`} fillOpacity={0.25} stroke={`url(#${grad})`} strokeWidth={1.5} strokeLinejoin="round" />
      </motion.g>

      {pts.map(([x, y], i) => (
        <motion.circle
          key={DIMENSIONS[i].id}
          cx={x}
          cy={y}
          r={4}
          fill={i % 2 ? '#7C5CFF' : '#00E5A0'}
          filter={`url(#${glow})`}
          style={{ transformOrigin: `${x}px ${y}px`, transformBox: 'view-box' }}
          initial={live ? { scale: 0, opacity: 0 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: live ? 0.45 + i * 0.09 : 0, type: 'spring', stiffness: 300, damping: 14 }}
        />
      ))}

      {DIMENSIONS.map((d, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        const x = C + LABEL_R * Math.cos(a);
        const y = C + LABEL_R * Math.sin(a);
        const cos = Math.cos(a);
        const anchor = Math.abs(cos) < 0.1 ? 'middle' : cos > 0 ? 'start' : 'end';
        return (
          <text
            key={d.id}
            x={x + (anchor === 'start' ? -14 : anchor === 'end' ? 14 : 0)}
            y={y}
            textAnchor={anchor}
            dominantBaseline="middle"
            className="font-mono"
            fontSize={11}
            letterSpacing={1}
            fill="#9B9B9B"
          >
            {d.name.toUpperCase()}
          </text>
        );
      })}
    </svg>
  );
}
