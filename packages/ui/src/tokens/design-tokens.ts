/** Valeurs de design tokens neutres, indépendantes de toute identité visuelle. */

export interface ColorTokens {
  background: string;
  surface: string;
  foreground: string;
  muted: string;
  border: string;
  primary: string;
  primaryContrast: string;
  primaryHover: string;
  secondary: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  focus: string;
  overlay: string;
}

export interface ScaleTokens {
  xs: string;
  sm: string;
  md: string;
  lg: string;
  xl: string;
}

export interface RadiusTokens {
  sm: string;
  md: string;
  lg: string;
  full: string;
}

export interface ShadowTokens {
  sm: string;
  md: string;
  lg: string;
}

export interface TransitionTokens {
  fast: string;
  normal: string;
}

export interface ZIndexTokens {
  overlay: number;
  modal: number;
  tooltip: number;
}

export interface BreakpointTokens {
  sm: string;
  md: string;
  lg: string;
  xl: string;
}

export interface DesignTokens {
  colors: ColorTokens;
  space: ScaleTokens;
  radius: RadiusTokens;
  fontSize: ScaleTokens;
  shadow: ShadowTokens;
  transition: TransitionTokens;
  zIndex: ZIndexTokens;
  breakpoints: BreakpointTokens;
}

export type TokenOverrides = {
  [K in keyof DesignTokens]?: Partial<DesignTokens[K]>;
};

export const baseTokens: DesignTokens = {
  colors: {
    background: '#ffffff',
    surface: '#ffffff',
    foreground: '#111827',
    muted: '#4b5563',
    border: '#d1d5db',
    primary: '#2563eb',
    primaryContrast: '#ffffff',
    primaryHover: '#1d4ed8',
    secondary: '#e5e7eb',
    success: '#15803d',
    warning: '#b45309',
    danger: '#dc2626',
    info: '#1d4ed8',
    focus: '#2563eb',
    overlay: 'rgb(17 24 39 / 0.55)',
  },
  space: { xs: '0.25rem', sm: '0.5rem', md: '1rem', lg: '1.5rem', xl: '2rem' },
  radius: { sm: '0.25rem', md: '0.5rem', lg: '0.75rem', full: '9999px' },
  fontSize: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
  },
  shadow: {
    sm: '0 1px 2px rgb(0 0 0 / 0.08)',
    md: '0 4px 12px rgb(0 0 0 / 0.12)',
    lg: '0 12px 32px rgb(0 0 0 / 0.18)',
  },
  transition: { fast: '150ms ease', normal: '250ms ease' },
  zIndex: { overlay: 1000, modal: 1100, tooltip: 1200 },
  breakpoints: { sm: '40rem', md: '48rem', lg: '64rem', xl: '80rem' },
};

/** Merge base DesignTokens with TokenOverrides to produce a complete DesignTokens. */
export function mergeTokens(base: DesignTokens, overrides: TokenOverrides): DesignTokens {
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
