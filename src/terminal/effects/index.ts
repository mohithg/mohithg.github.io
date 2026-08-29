/**
 * Effect registry.
 *
 * Effects are pure frame generators, so the driver only needs to know their id,
 * their target fps, and how to reset them when the viewport changes.
 */

import type { Effect } from '../types';
import { fire } from './fire';
import { plasma } from './plasma';
import { starfield } from './starfield';
import { tunnel } from './tunnel';
import { matrix } from './matrix';
import { scroller } from './scroller';
import { life } from './life';

export const EFFECTS: readonly Effect[] = [fire, plasma, starfield, tunnel, matrix, scroller, life];

export const effectById = (id: string | null): Effect | null =>
  id ? EFFECTS.find((e) => e.id === id) ?? null : null;

export const effectIds = (): string[] => EFFECTS.map((e) => e.id);
