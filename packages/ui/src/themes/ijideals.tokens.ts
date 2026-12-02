/** Thème iJideals — Identité visuelle commerce (Marketing/Boutique).
 * Variant "ijideals" appliqué par-dessus la base neutre via resolveTheme().
 * Palette teal/orange chaleureuse, ancrage confiance.
 * Voir DESIGN_SYSTEM_SPECS.md §2.2.2 pour la référence complète.
 */
import type { TokenOverrides } from '../tokens/design-tokens.js';

/** Identité iJideals en mode clair. */
export const ijidealsLightOverlay: TokenOverrides = {
  colors: {
    primary: '#0F766E',           // Teal 700 — AA contrast on white (4.5:1+)
    primaryHover: '#115E59',      // Teal 800
    primaryContrast: '#FFFFFF',
    secondary: '#F97316',         // Orange 500 — chaleur boutique
    background: '#FAFAFA',        // Near white
    surface: '#FFFFFF',
    foreground: '#171717',        // Texte haut contraste
    muted: '#737373',
    border: '#E5E5E5',
    success: '#16A34A',           // Green 600
    warning: '#F59E0B',           // Amber 500
    danger: '#DC2626',            // Red 600
    info: '#0D9488',
    focus: '#0D9488',
    overlay: 'rgb(23 23 23 / 0.48)',
  },
  radius: { sm: '0.375rem', md: '0.625rem', lg: '1rem', full: '9999px' }, // Softer corners
  space: { xs: '0.25rem', sm: '0.5rem', md: '1rem', lg: '1.5rem', xl: '2rem' },
  shadow: {
    sm: '0 1px 2px rgba(0,0,0,0.05)',
    md: '0 4px 12px rgba(0,0,0,0.08)',
    lg: '0 12px 28px rgba(0,0,0,0.12)',
  },
  transition: { fast: '150ms', normal: '250ms' }, // More deliberate
};

/** Identité iJideals en mode sombre. */
export const ijidealsDarkOverlay: TokenOverrides = {
  colors: {
    primary: '#5EEAD4',           // Teal 300 — contrast on dark surface
    primaryHover: '#81A9C1',      // Teal 200
    primaryContrast: '#042F2E',   // Teal 950
    secondary: '#FDBA74',         // Orange 300
    background: '#171717',
    surface: '#262626',
    foreground: '#F5F5F5',
    muted: '#A3A3A3',
    border: '#404040',
    success: '#4ADE80',
    warning: '#FCD34D',
    danger: '#F87171',
    info: '#5EEAD4',
    focus: '#5EEAD4',
    overlay: 'rgb(0 0 0 / 0.7)',
  },
};

/** Overlay complet par mode, consommé par le résolveur de thème. */
export const ijidealsThemeOverlay: Record<'light' | 'dark', TokenOverrides> = {
  light: ijidealsLightOverlay,
  dark: ijidealsDarkOverlay,
};