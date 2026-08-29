/**
 * Palettes. The default mirrors the site tokens in src/styles/global.css so
 * /terminal reads as the same product rather than a bolted-on toy.
 */

import type { Theme } from './types';

export const THEMES: Record<string, Theme> = {
  mohith: {
    name: 'mohith',
    bg: '#0A0A0F',
    fg: '#F5F5F0',
    dim: '#9B9B9B',
    muted: '#6E6E76',
    accent: '#7C5CFF', // violet
    accent2: '#00E5A0', // mint
    accent3: '#FF5C8A', // pink
    border: '#232333',
    borderActive: '#7C5CFF',
    selBg: '#7C5CFF',
    selFg: '#F5F5F0',
  },
  amber: {
    name: 'amber',
    bg: '#0B0800',
    fg: '#FFB000',
    dim: '#B37B00',
    muted: '#6B4A00',
    accent: '#FFCF5C',
    accent2: '#FFB000',
    accent3: '#FF8A2B',
    border: '#3D2A00',
    borderActive: '#FFB000',
    selBg: '#FFB000',
    selFg: '#0B0800',
  },
  green: {
    name: 'green',
    bg: '#001100',
    fg: '#33FF66',
    dim: '#1F9940',
    muted: '#12662A',
    accent: '#7CFF9E',
    accent2: '#33FF66',
    accent3: '#B7FF00',
    border: '#0B3D19',
    borderActive: '#33FF66',
    selBg: '#33FF66',
    selFg: '#001100',
  },
  ice: {
    name: 'ice',
    bg: '#04080F',
    fg: '#DCEEFF',
    dim: '#7FA6C8',
    muted: '#4C6A85',
    accent: '#5CC8FF',
    accent2: '#7CF5E0',
    accent3: '#9C8CFF',
    border: '#153048',
    borderActive: '#5CC8FF',
    selBg: '#5CC8FF',
    selFg: '#04080F',
  },
};

export const DEFAULT_THEME = 'mohith';

export const themeByName = (name: string): Theme => THEMES[name] ?? THEMES[DEFAULT_THEME];

export const themeNames = (): string[] => Object.keys(THEMES);
