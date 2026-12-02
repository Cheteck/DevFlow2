import { tokensToCssVars } from '../tokens/css-vars.js';
import {
  baseTokens,
  type DesignTokens,
  type TokenOverrides,
} from '../tokens/design-tokens.js';
import type { ThemeMode, ThemeName } from '../types.js';
import { ijidealsDarkOverlay, ijidealsLightOverlay } from './ijideals.tokens.js';

export interface ResolvedTheme {
  name: ThemeName;
  mode: 'light' | 'dark';
  tokens: DesignTokens;
  cssVars: string;
}

const LIGHT_MODE: TokenOverrides = {
  colors: {
    background: '#ffffff',
    surface: '#ffffff',
    foreground: '#111827',
    muted: '#4b5563',
    border: '#d1d5db',
    secondary: '#e5e7eb',
    overlay: 'rgb(17 24 39 / 0.55)',
  },
};

const DARK_MODE: TokenOverrides = {
  colors: {
    background: '#111827',
    surface: '#1f2937',
    foreground: '#f9fafb',
    muted: '#d1d5db',
    border: '#4b5563',
    secondary: '#374151',
    success: '#86efac',
    warning: '#fcd34d',
    danger: '#fca5a5',
    info: '#93c5fd',
    overlay: 'rgb(0 0 0 / 0.7)',
  },
};

const IDENTITY: Record<ThemeName, Record<'light' | 'dark', TokenOverrides>> = {
  mosaix: {
    light: {
      colors: { primary: '#2563eb', primaryHover: '#1d4ed8', primaryContrast: '#ffffff', focus: '#2563eb' },
    },
    dark: {
      colors: { primary: '#93c5fd', primaryHover: '#bfdbfe', primaryContrast: '#111827', focus: '#93c5fd' },
    },
  },
  ijideals: { light: ijidealsLightOverlay, dark: ijidealsDarkOverlay },
};

function mergeTokens(base: DesignTokens, overrides: TokenOverrides): DesignTokens {
  return {
    colors: { ...base.colors, ...overrides.colors },
    space: { ...base.space, ...overrides.space },
    radius: { ...base.radius, ...overrides.radius },
    fontSize: { ...base.fontSize, ...overrides.fontSize },
    shadow: { ...base.shadow, ...overrides.shadow },
    transition: { ...base.transition, ...overrides.transition },
    zIndex: { ...base.zIndex, ...overrides.zIndex },
    breakpoints: { ...base.breakpoints, ...overrides.breakpoints },
  };
}

export function resolveMode(
  preference: ThemeMode,
  systemPrefersDark = false,
): 'light' | 'dark' {
  return preference === 'system'
    ? systemPrefersDark
      ? 'dark'
      : 'light'
    : preference;
}

export function resolveTheme(
  name: ThemeName,
  mode: 'light' | 'dark',
  overrides: TokenOverrides = {},
): ResolvedTheme {
  const tokens = mergeTokens(
    mergeTokens(
      mergeTokens(baseTokens, mode === 'dark' ? DARK_MODE : LIGHT_MODE),
      IDENTITY[name][mode],
    ),
    overrides,
  );
  return { name, mode, tokens, cssVars: tokensToCssVars(tokens, '.ui-theme') };
}
