# Design System Specifications — Shared UI Package

**Version:** 1.0.0
**Date:** 27 novembre 2026
**Status:** Draft for Review
**Package Target:** `@ijideals/ui` (BAC sous `apps/ui` ou `packages/ui`)

---

## 1. Contexte et Objectifs

### 1.1 Contexte Actuel (d'après l'audit consolidé)

| Aspect | État Actuel |
|--------|-------------|
| **Stack** | TypeScript ES2022, pnpm workspace, tsx/tsc composite |
| **Architecture** | DDD / BAC (Bounded Application Contexts) |
| **Core Frontend** | `@mosaix/shell-renderer`, `@mosaix/theme`, `@mosaix/ui-runtime` |
| **Tokens** | `DesignTokens` dans `@mosaix/contracts` (colors, typography, spacing, radius, shadows, motion) |
| **CSS** | Classes utilitaires Tailwind + variables CSS `--color-*` injectées par `@mosaix/theme` |
| **Isolation** | Forte entre BACs via `@mosaix/contracts` et `eslintBoundaries` |
| **Réutilisation** | Maximale via contrats transversaux (`WidgetContract`, `ExperienceContract`, `CompositionContext`, `LayoutContract`, `NavigationContract`, `SurfaceContract`, `ContributionContract`) |

### 1.2 Objectifs du Package UI Partagé

1. **Factoriser** les composants UI récurrents (glass-card, offer-card, sidebar, header, formulaires, etc.)
2. **Standardiser** l'accessibilité (ARIA, focus management, reduced motion)
3. **Permettre** deux identités visuelles distinctes (MosaiX / iJideals) via **theme variants** sur une fondation commune
4. **Garantir** la production quality : TypeScript strict, tests, Storybook, documentation
5. **Respecter** les frontières BAC : le package UI ne contient **aucune logique métier** — seulement des primitives d'affichage

---

## 2. Fondations du Design System (Design Tokens)

### 2.1 Structure de Tokens Étendue

Basée sur `DesignTokens` existant (`@mosaix/contracts/src/theme/design-tokens.ts`), étendue pour couvrir tous les besoins :

```typescript
// packages/ui/src/tokens/design-tokens.extended.ts
export interface ExtendedDesignTokens {
  // === CORE (existant) ===
  colors: ColorTokens;           // 22+ clés sémantiques
  typography: TypographyTokens;  // 10+ clés
  spacing: SpacingTokens;        // 5 clés (xs..xl)
  radius: RadiusTokens;          // 4 clés (sm..full)
  shadows: ShadowTokens;         // 3 clés (sm..lg)
  motion: MotionTokens;          // 4 clés (duration, easing)

  // === EXTENSIONS REQUISES ===
  breakpoints: BreakpointTokens;      // Mobile-first breakpoints
  zIndex: ZIndexTokens;               // Layering systematique
  opacity: OpacityTokens;             // États disabled/hover/focus
  border: BorderTokens;               // Épaisseurs + styles
  transition: TransitionTokens;       // Durées + courbes par usage
  iconography: IconographyTokens;     // Tailles d'icônes standardisées
  layout: LayoutTokens;               // Containers, grids, sidebar widths
  elevation: ElevationTokens;         // Alias shadows + z-index combinés
}

export interface BreakpointTokens {
  xs: string;    // 320px
  sm: string;    // 640px
  md: string;    // 768px
  lg: string;    // 1024px
  xl: string;    // 1280px
  '2xl': string; // 1536px
  // Raw values for CSS vars
  raw: {
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
    '2xl': number;
  };
}

export interface ZIndexTokens {
  hide: number;        // -1
  base: number;        // 0
  dropdown: number;    // 1000
  sticky: number;      // 1100
  modal: number;       // 1300
  popover: number;     // 1400
  tooltip: number;     // 1500
  toast: number;       // 1700
  overlay: number;     // 100
}

export interface OpacityTokens {
  disabled: number;      // 0.38
  hover: number;         // 0.08
  focus: number;         // 0.12
  pressed: number;       // 0.16
  overlay: number;       // 0.32
  subtle: number;        // 0.06
}

export interface BorderTokens {
  width: { none: 0; thin: 1; thick: 2 };
  style: { solid: 'solid'; dashed: 'dashed'; none: 'none' };
  radius: RadiusTokens; // Reference to radius tokens
}

export interface TransitionTokens {
  duration: MotionTokens['duration']; // Reuse motion durations
  easing: MotionTokens['easing'];
  // Usage-specific presets
  presets: {
    fast: string;      // e.g. "150ms ease-out"
    normal: string;    // e.g. "200ms ease-in-out"
    slow: string;      // e.g. "300ms ease-in-out"
    spring: string;    // e.g. "cubic-bezier(0.34, 1.56, 0.64, 1)"
  };
}

export interface IconographyTokens {
  xs: string;    // 12px
  sm: string;    // 16px
  md: string;    // 20px
  lg: string;    // 24px
  xl: string;    // 32px
  '2xl': string; // 48px
}

export interface LayoutTokens {
  container: {
    maxWidth: string;      // 1280px
    padding: SpacingTokens['md'];
  };
  sidebar: {
    primaryWidth: string;   // 72px (rail)
    secondaryWidth: string; // 256px (24rem)
    mobileDrawerWidth: string; // 280px
  };
  header: {
    height: string;        // 56px (h-14)
  };
  grid: {
    columns: 12;
    gutter: SpacingTokens['md'];
  };
}

export interface ElevationTokens {
  level0: string;  // flat (no shadow)
  level1: string;  // card resting
  level2: string;  // card hover
  level3: string;  // modal/dropdown
  level4: string;  // toast/tooltip
  // Each maps to: shadow + z-index combination
}
```

### 2.2 Theme Variants — Identités Visuelles Distinctes

Deux **theme variants** (overlays) définis comme `Partial<ExtendedDesignTokens>` appliqués sur la base commune :

#### 2.2.1 Variant "MosaiX Platform" (Défaut)

```typescript
// packages/ui/src/themes/mosaix.tokens.ts
export const mosaixThemeOverlay: Partial<ExtendedDesignTokens> = {
  colors: {
    // Brand
    primary: '#6366F1',           // Indigo 500
    primaryHover: '#4F46E5',      // Indigo 600
    onPrimary: '#FFFFFF',
    secondary: '#8B5CF6',         // Violet 500
    onSecondary: '#FFFFFF',

    // Surface hierarchy (Material 3 inspired)
    background: '#0A0A0F',        // Near black
    surface: '#13131A',           // Elevated surface
    surfaceContainer: '#1C1C24',  // Container
    surfaceContainerLow: '#18181F',
    surfaceContainerHigh: '#24242E',
    surfaceContainerHighest: '#2E2E3A',

    // Text
    text: '#E8E8ED',
    textMuted: '#9A9AA3',
    onSurface: '#E8E8ED',
    onSurfaceVariant: '#9A9AA3',

    // Borders & Dividers
    border: '#2E2E3A',
    outlineVariant: '#3A3A4A',

    // Semantic
    accent: '#F59E0B',            // Amber 500
    danger: '#EF4444',            // Red 500
    error: '#EF4444',
    warning: '#F59E0B',
    success: '#22C55E',           // Green 500

    // Interactive states
    primaryContainer: '#312E81',  // Indigo 900
    onPrimaryContainer: '#E0E7FF',
    secondaryContainer: '#4C1D95', // Violet 900
    errorContainer: '#7F1D1D',    // Red 900
    onErrorContainer: '#FECACA',
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
    fontSizeBase: '0.875rem',     // 14px
    fontSizeSm: '0.75rem',        // 12px
    fontSizeLg: '1rem',           // 16px
    fontWeightNormal: 400,
    fontWeightMedium: 500,
    fontWeightBold: 700,
    lineHeight: 1.5,
    heading: 'clamp(1.5rem, 4vw, 2.5rem)',
  },
  spacing: { xs: '0.25rem', sm: '0.5rem', md: '1rem', lg: '1.5rem', xl: '2rem' },
  radius: { sm: '0.375rem', md: '0.5rem', lg: '0.75rem', full: '9999px' },
  shadows: {
    sm: '0 1px 2px rgba(0,0,0,0.3)',
    md: '0 4px 8px rgba(0,0,0,0.4)',
    lg: '0 12px 24px rgba(0,0,0,0.5)',
  },
  motion: {
    durationFast: '150ms',
    durationNormal: '200ms',
    durationSlow: '300ms',
    easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
  },
  breakpoints: {
    xs: '320px', sm: '640px', md: '768px', lg: '1024px', xl: '1280px', '2xl': '1536px',
    raw: { xs: 320, sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 },
  },
  zIndex: { hide: -1, base: 0, dropdown: 1000, sticky: 1100, modal: 1300, popover: 1400, tooltip: 1500, toast: 1700, overlay: 100 },
  opacity: { disabled: 0.38, hover: 0.08, focus: 0.12, pressed: 0.16, overlay: 0.32, subtle: 0.06 },
  iconography: { xs: '12px', sm: '16px', md: '20px', lg: '24px', xl: '32px', '2xl': '48px' },
  layout: {
    container: { maxWidth: '1280px', padding: '1rem' },
    sidebar: { primaryWidth: '72px', secondaryWidth: '256px', mobileDrawerWidth: '280px' },
    header: { height: '56px' },
    grid: { columns: 12, gutter: '1rem' },
  },
  elevation: {
    level0: 'none',
    level1: '0 1px 3px rgba(0,0,0,0.3), 0 1px 2px rgba(0,0,0,0.2)',
    level2: '0 4px 12px rgba(0,0,0,0.4), 0 2px 4px rgba(0,0,0,0.3)',
    level3: '0 12px 28px rgba(0,0,0,0.5), 0 4px 8px rgba(0,0,0,0.4)',
    level4: '0 20px 40px rgba(0,0,0,0.6)',
  },
};
```

#### 2.2.2 Variant "iJideals Commerce" (Marketing/Boutique)

```typescript
// packages/ui/src/themes/ijideals.tokens.ts
export const ijidealsThemeOverlay: Partial<ExtendedDesignTokens> = {
  colors: {
    // Brand — warmer, trust-oriented
    primary: '#0D9488',           // Teal 600
    primaryHover: '#0F766E',      // Teal 700
    onPrimary: '#FFFFFF',
    secondary: '#F97316',         // Orange 500
    onSecondary: '#FFFFFF',

    // Surface — lighter, cleaner
    background: '#FAFAFA',        // Near white
    surface: '#FFFFFF',
    surfaceContainer: '#F5F5F5',
    surfaceContainerLow: '#F8F8F8',
    surfaceContainerHigh: '#EEEEEE',
    surfaceContainerHighest: '#E0E0E0',

    // Text — high contrast
    text: '#171717',
    textMuted: '#737373',
    onSurface: '#171717',
    onSurfaceVariant: '#525252',

    // Borders
    border: '#E5E5E5',
    outlineVariant: '#D4D4D4',

    // Semantic
    accent: '#F59E0B',            // Amber 500 (shared)
    danger: '#DC2626',            // Red 600
    error: '#DC2626',
    warning: '#F59E0B',
    success: '#16A34A',           // Green 600

    // Interactive containers
    primaryContainer: '#CCFBF1',  // Teal 100
    onPrimaryContainer: '#042F2E', // Teal 950
    secondaryContainer: '#FFEDD5', // Orange 100
    onSecondaryContainer: '#431407', // Orange 950
    errorContainer: '#FEE2E2',    // Red 100
    onErrorContainer: '#991B1B',  // Red 900
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif', // Shared font
    fontSizeBase: '0.9375rem',    // 15px — slightly larger for readability
    fontSizeSm: '0.8125rem',      // 13px
    fontSizeLg: '1.0625rem',      // 17px
    fontWeightNormal: 400,
    fontWeightMedium: 500,
    fontWeightBold: 600,          // Slightly less aggressive
    lineHeight: 1.6,              // More generous
    heading: 'clamp(1.75rem, 5vw, 3rem)',
  },
  spacing: { xs: '0.25rem', sm: '0.5rem', md: '1rem', lg: '1.5rem', xl: '2rem' },
  radius: { sm: '0.375rem', md: '0.625rem', lg: '1rem', full: '9999px' }, // Softer corners
  shadows: {
    sm: '0 1px 2px rgba(0,0,0,0.05)',
    md: '0 4px 12px rgba(0,0,0,0.08)',
    lg: '0 12px 28px rgba(0,0,0,0.12)',
  },
  motion: {
    durationFast: '150ms',
    durationNormal: '250ms',      // Slightly slower, more deliberate
    durationSlow: '350ms',
    easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)', // More organic
  },
  breakpoints: {
    xs: '320px', sm: '640px', md: '768px', lg: '1024px', xl: '1280px', '2xl': '1536px',
    raw: { xs: 320, sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 },
  },
  zIndex: { hide: -1, base: 0, dropdown: 1000, sticky: 1100, modal: 1300, popover: 1400, tooltip: 1500, toast: 1700, overlay: 100 },
  opacity: { disabled: 0.45, hover: 0.06, focus: 0.1, pressed: 0.12, overlay: 0.25, subtle: 0.04 },
  iconography: { xs: '12px', sm: '16px', md: '20px', lg: '24px', xl: '32px', '2xl': '48px' },
  layout: {
    container: { maxWidth: '1200px', padding: '1.25rem' }, // Slightly narrower, more padding
    sidebar: { primaryWidth: '72px', secondaryWidth: '280px', mobileDrawerWidth: '300px' },
    header: { height: '64px' }, // Taller header
    grid: { columns: 12, gutter: '1.25rem' },
  },
  elevation: {
    level0: 'none',
    level1: '0 1px 2px rgba(0,0,0,0.05)',
    level2: '0 4px 12px rgba(0,0,0,0.08)',
    level3: '0 12px 28px rgba(0,0,0,0.12), 0 4px 8px rgba(0,0,0,0.08)',
    level4: '0 20px 40px rgba(0,0,0,0.15)',
  },
};
```

### 2.3 Résolution des Tokens (Runtime)

Le package UI expose une fonction `resolveTheme(variant: 'mosaix' | 'ijideals', tenantOverrides?)` qui :

1. Part des **base tokens** (valeurs par défaut neutres)
2. Applique le **variant overlay** (MosaiX ou iJideals)
3. Applique les **tenant overrides** (personnalisation client)
4. Retourne `ExtendedDesignTokens` complet → injecté comme variables CSS `--ui-*`

```typescript
// packages/ui/src/theme/theme-resolver.ts
import { resolveTokens } from '@mosaix/theme';
import type { ExtendedDesignTokens } from '../tokens/design-tokens.extended.js';
import { mosaixThemeOverlay } from './mosaix.tokens.js';
import { ijidealsThemeOverlay } from './ijideals.tokens.js';

const BASE_TOKENS: ExtendedDesignTokens = { /* valeurs neutres fallback */ };

export type ThemeVariant = 'mosaix' | 'ijideals';

const VARIANT_OVERLAYS: Record<ThemeVariant, Partial<ExtendedDesignTokens>> = {
  mosaix: mosaixThemeOverlay,
  ijideals: ijidealsThemeOverlay,
};

export function resolveTheme(
  variant: ThemeVariant,
  tenantOverrides?: Partial<ExtendedDesignTokens>,
): ExtendedDesignTokens {
  return resolveTokens(BASE_TOKENS, VARIANT_OVERLAYS[variant], tenantOverrides) as ExtendedDesignTokens;
}

export function tokensToCssVars(tokens: ExtendedDesignTokens): string {
  // Flat conversion: --ui-color-primary, --ui-spacing-md, etc.
  // Supports nested objects via dot notation
}
```

---

## 3. Liste Définitive des Composants UI Partagés

### 3.1 Classification par Catégorie

| Catégorie | Composants | Priorité | Statut |
|-----------|------------|----------|--------|
| **Layout & Structure** | `Container`, `Grid`, `Flex`, `Stack`, `Section`, `Sidebar`, `Header`, `Footer` | P0 | 🟢 Existant (partiel) |
| **Surfaces & Containers** | `Card`, `GlassCard`, `Surface`, `Panel`, `Modal`, `Drawer`, `Popover`, `Tooltip` | P0 | 🟢 Existant (partiel) |
| **Navigation** | `Tabs`, `Breadcrumb`, `Pagination`, `Stepper`, `NavItem`, `SidebarNav`, `UserMenu` | P0 | 🟢 Existant (partiel) |
| **Data Display** | `Table`, `DataGrid`, `List`, `ListItem`, `Avatar`, `Badge`, `Chip`, `Tag`, `Stat`, `Progress`, `Skeleton`, `EmptyState`, `ErrorState` | P0 | 🟡 Partiel |
| **Forms & Inputs** | `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Checkbox`, `Radio`, `Switch`, `Slider`, `DatePicker`, `FileUpload`, `FormField`, `FormSection`, `FormActions` | P0 | 🟡 Partiel |
| **Feedback** | `Alert`, `Toast`, `Notification`, `Dialog`, `ConfirmationDialog`, `LoadingSpinner`, `LoadingOverlay`, `ProgressBar` | P0 | 🟡 Partiel |
| **Typography** | `Heading`, `Text`, `Label`, `Code`, `Blockquote`, `Link` | P1 | 🔴 Nouveau |
| **Media** | `Image`, `Avatar`, `Icon`, `Video`, `Carousel` | P1 | 🔴 Nouveau |
| **Utilities** | `Portal`, `FocusTrap`, `ClickOutside`, `ResizeObserver`, `IntersectionObserver` | P1 | 🔴 Nouveau |

### 3.2 Inventaire Détaillé (Composants P0 — Must Have)

#### 3.2.1 Layout & Structure

| Composant | Description | Props Clés | Variants | A11y |
|-----------|-------------|------------|----------|------|
| `Container` | Wrapper responsive max-width | `size: 'sm'|'md'|'lg'|'xl'|'full'`, `padding` | — | landmark `main` |
| `Grid` | CSS Grid 12 colonnes | `cols: 1-12`, `gap`, `responsive` | — | — |
| `Flex` / `Stack` | Flexbox helpers | `direction`, `align`, `justify`, `gap`, `wrap` | `inline` | — |
| `Section` | Section sémantique | `tag: 'section'|'article'|'aside'`, `ariaLabel` | — | `aria-labelledby` |
| `Sidebar` | Barre latérale responsive | `variant: 'primary'|'secondary'|'drawer'`, `collapsible`, `width` | `rail`, `full` | `nav`, `aria-label`, focus trap (drawer) |
| `Header` | En-tête application | `actions`, `breadcrumb`, `userMenu` | `sticky`, `floating` | `header`, `role="banner"` |
| `Footer` | Pied de page | `links`, `copyright` | — | `footer`, `role="contentinfo"` |

#### 3.2.2 Surfaces & Containers

| Composant | Description | Props Clés | Variants | A11y |
|-----------|-------------|------------|----------|------|
| `Card` | Carte de base | `elevation: 0-4`, `padding`, `hoverable` | `outlined`, `filled`, `elevated` | — |
| `GlassCard` | Carte effet verre (existant) | `blur`, `borderOpacity`, `elevation` | `subtle`, `strong` | — |
| `Surface` | Surface générique | `level: 0-3`, `interactive` | — | — |
| `Panel` | Panneau latéral/bas | `position: 'left'|'right'|'bottom'`, `open`, `onClose` | `modal`, `non-modal` | `role="dialog"`, focus trap, `aria-modal` |
| `Modal` | Dialogue modale | `open`, `onClose`, `size`, `title`, `description` | `alert`, `confirm`, `form`, `fullscreen` | `role="dialog"`, `aria-modal`, `aria-labelledby`, `aria-describedby`, focus trap, ESC close |
| `Drawer` | Tiroir latéral | `open`, `onClose`, `position`, `size` | `modal`, `dismissible` | `role="dialog"`, focus trap |
| `Popover` | Popover ancré | `anchor`, `open`, `placement`, `content` | `menu`, `tooltip`, `dropdown` | `role="menu"` / `tooltip`, focus management |
| `Tooltip` | Info-bulle | `content`, `placement`, `delay` | `plain`, `rich` | `role="tooltip"`, `aria-describedby` |

#### 3.2.3 Navigation

| Composant | Description | Props Clés | Variants | A11y |
|-----------|-------------|------------|----------|------|
| `Tabs` | Onglets | `items`, `active`, `onChange`, `variant` | `line`, `enclosed`, `soft`, `pills` | `role="tablist"`, `aria-selected`, `aria-controls`, keyboard nav |
| `Breadcrumb` | Fil d'Ariane | `items`, `separator`, `maxItems` | `default`, `collapsed` | `nav`, `aria-label="breadcrumb"`, `aria-current="page"` |
| `Pagination` | Pagination | `page`, `total`, `onChange`, `siblings` | `default`, `compact` | `nav`, `aria-label="pagination"`, `aria-current`, `aria-label` sur boutons |
| `Stepper` | Étapes | `steps`, `active`, `onChange`, `orientation` | `horizontal`, `vertical`, `numbered` | `role="list"`, `aria-current="step"` |
| `NavItem` | Élément navigation | `href`, `icon`, `label`, `badge`, `active`, `disabled` | `rail`, `full`, `compact` | `aria-current`, `aria-disabled` |
| `SidebarNav` | Navigation sidebar (existant) | `items`, `activeRoute`, `variant` | `primary`, `secondary` | `nav`, `aria-label` |
| `UserMenu` | Menu utilisateur (existant) | `user`, `items`, `onAction` | `dropdown`, `popover` | `role="menu"`, focus trap, keyboard nav |

#### 3.2.4 Data Display

| Composant | Description | Props Clés | Variants | A11y |
|-----------|-------------|------------|----------|------|
| `Table` | Tableau de données | `columns`, `data`, `sortable`, `selectable`, `pagination` | `striped`, `bordered`, `hover` | `table`, `thead`/`tbody`, `scope="col"`, `aria-sort` |
| `DataGrid` | Grille de cartes | `items`, `renderItem`, `columns`, `gap` | `auto`, `fixed` | `role="list"`, `role="listitem"` |
| `List` / `ListItem` | Liste simple | `items`, `renderItem`, `dividers` | `plain`, `divided`, `interactive` | `role="list"`, `role="listitem"` |
| `Avatar` | Avatar utilisateur/entité | `src`, `alt`, `name`, `size`, `shape` | `circle`, `square`, `status` | `img[alt]`, `role="img"` |
| `Badge` | Badge de statut/comptage | `content`, `variant`, `size`, `dot` | `default`, `outline`, `soft`, `dot` | `aria-label` si icon-only |
| `Chip` | Puce interactive | `label`, `onRemove`, `icon`, `selected`, `disabled` | `filter`, `input`, `choice` | `role="button"` / `option`, `aria-pressed`/`aria-selected` |
| `Tag` | Étiquette non-interactive | `label`, `variant`, `icon` | `default`, `outline` | — |
| `Stat` | Valeur clé + label | `value`, `label`, `trend`, `icon`, `size` | `default`, `compact` | — |
| `Progress` | Barre de progression | `value`, `max`, `variant`, `size`, `label` | `determinate`, `indeterminate`, `buffer` | `role="progressbar"`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-label` |
| `Skeleton` | Placeholder chargement | `variant: 'text'|'circular'|'rectangular'`, `width`, `height`, `animation` | `pulse`, `wave` | `aria-hidden="true"` |
| `EmptyState` | État vide (existant) | `icon`, `title`, `description`, `action` | `default`, `illustrated` | — |
| `ErrorState` | État erreur | `title`, `message`, `action`, `retry` | `default`, `inline` | `role="alert"` |

#### 3.2.5 Forms & Inputs

| Composant | Description | Props Clés | Variants | A11y |
|-----------|-------------|------------|----------|------|
| `Button` | Bouton principal | `variant`, `size`, `disabled`, `loading`, `icon`, `fullWidth` | `primary`, `secondary`, `outline`, `ghost`, `danger`, `link` | `type="button"`, `aria-disabled`, `aria-busy` |
| `IconButton` | Bouton icône | `icon`, `label`, `variant`, `size`, `disabled` | `default`, `outline`, `ghost` | `aria-label` **requis**, `aria-pressed` si toggle |
| `Input` | Champ texte | `type`, `value`, `onChange`, `label`, `error`, `hint`, `icon`, `placeholder` | `default`, `outlined`, `filled` | `label` associé, `aria-invalid`, `aria-describedby` |
| `Textarea` | Zone de texte | `value`, `onChange`, `label`, `error`, `hint`, `rows`, `resize` | `default`, `outlined`, `filled` | Même que Input |
| `Select` | Sélecteur natif | `options`, `value`, `onChange`, `label`, `error`, `placeholder`, `multiple` | `default`, `outlined`, `filled` | `label`, `aria-invalid`, `aria-describedby` |
| `Checkbox` | Case à cocher | `checked`, `onChange`, `label`, `indeterminate`, `disabled` | `default`, `inline` | `role="checkbox"`, `aria-checked`, `aria-label` via label |
| `Radio` / `RadioGroup` | Boutons radio | `options`, `value`, `onChange`, `label`, `orientation` | `default`, `cards` | `role="radiogroup"`, `role="radio"`, `aria-checked` |
| `Switch` | Interrupteur | `checked`, `onChange`, `label`, `description`, `disabled` | `default`, `compact` | `role="switch"`, `aria-checked`, `aria-label` |
| `Slider` | Curseur | `value`, `onChange`, `min`, `max`, `step`, `label`, `disabled` | `default`, `range` | `role="slider"`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-label` |
| `DatePicker` | Sélecteur date | `value`, `onChange`, `label`, `mode: 'single'|'range'`, `disabled` | `inline`, `popover` | `role="dialog"` (popover), `aria-label` |
| `FileUpload` | Upload fichier | `accept`, `multiple`, `maxSize`, `onChange`, `dropzone` | `default`, `compact` | `role="button"`, `aria-label`, `aria-describedby` |
| `FormField` | Wrapper champ + label + error + hint | `label`, `error`, `hint`, `required`, `children` | — | Génère `id` unique, lie `aria-describedby` |
| `FormSection` | Section de formulaire | `title`, `description`, `children` | — | `fieldset` + `legend` |
| `FormActions` | Barre d'actions formulaire | `primary`, `secondary`, `align` | — | — |

#### 3.2.6 Feedback

| Composant | Description | Props Clés | Variants | A11y |
|-----------|-------------|------------|----------|------|
| `Alert` | Message d'alerte | `variant`, `title`, `description`, `icon`, `action`, `dismissible` | `info`, `success`, `warning`, `error`, `neutral` | `role="alert"` / `status`, `aria-live="polite"` |
| `Toast` | Notification toast | `variant`, `title`, `description`, `action`, `duration`, `onClose` | `default`, `prominent` | `role="status"`, `aria-live="polite"`, focus management |
| `Notification` | Centre notifications | `items`, `onAction`, `onDismiss` | `list`, `dropdown` | `role="region"`, `aria-label` |
| `Dialog` | Dialogue générique | `open`, `onClose`, `title`, `description`, `children`, `size` | `alert`, `confirm`, `form`, `fullscreen` | Voir `Modal` |
| `ConfirmationDialog` | Confirmation action | `title`, `message`, `confirmLabel`, `cancelLabel`, `variant`, `onConfirm`, `onCancel` | `danger`, `warning`, `info` | `role="alertdialog"`, `aria-modal`, focus trap |
| `LoadingSpinner` | Spinner | `size`, `color`, `label` | `default`, `overlay` | `role="status"`, `aria-label`, `aria-live="polite"` |
| `LoadingOverlay` | Overlay chargement | `open`, `message`, `spinner` | — | `role="status"`, `aria-modal`, `aria-busy` |
| `ProgressBar` | Barre progression linéaire | `value`, `max`, `variant`, `height`, `label`, `indeterminate` | `default`, `buffer` | `role="progressbar"` |

---

## 4. API Communes & Conventions

### 4.1 Props de Base (BaseProps)

```typescript
// packages/ui/src/types/base-props.ts
import type { HTMLAttributes, ForwardRefExoticComponent, RefAttributes } from 'react';

export interface BaseProps extends HTMLAttributes<HTMLElement> {
  /** Classe CSS additionnelle */
  className?: string;
  /** Identifiant de test */
  'data-testid'?: string;
  /** Désactive les animations (respecte prefers-reduced-motion) */
  reduceMotion?: boolean;
}

export interface PolymorphicProps<T extends React.ElementType = 'div'> {
  /** Élément ou composant à rendre */
  as?: T;
  /** Props transmises à l'élément rendu */
  // Omit conflicting props
}

export type ComponentProps<T extends React.ElementType, P = {}> = P &
  Omit<React.ComponentPropsWithoutRef<T>, keyof P | 'as'> & {
    as?: T;
  };

export interface ForwardRefComponent<T extends React.ElementType, P = {}> extends
  ForwardRefExoticComponent<ComponentProps<T, P> & RefAttributes<React.ElementRef<T>>> {}
```

### 4.2 Variants System (class-variance-authority style)

```typescript
// packages/ui/src/lib/variants.ts
import { cva, type VariantProps } from 'class-variance-authority';

export const buttonVariants = cva(
  'inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:bg-primary-hover shadow-sm',
        secondary: 'bg-secondary text-on-secondary hover:bg-secondary/90',
        outline: 'border border-outline-variant bg-transparent hover:bg-surface-variant',
        ghost: 'bg-transparent hover:bg-surface-variant',
        danger: 'bg-error text-on-error hover:bg-error/90',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-7 px-2 text-xs gap-1',
        sm: 'h-9 px-3 text-sm gap-1.5',
        md: 'h-10 px-4 text-base gap-2',
        lg: 'h-12 px-6 text-lg gap-2.5',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  }
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;
```

### 4.3 Theme-Aware Components

Tous les composants accèdent aux tokens via un **Context Provider** :

```typescript
// packages/ui/src/theme/ThemeProvider.tsx
import { createContext, useContext, ReactNode } from 'react';
import type { ExtendedDesignTokens } from '../tokens/design-tokens.extended.js';

interface ThemeContextValue {
  tokens: ExtendedDesignTokens;
  variant: 'mosaix' | 'ijideals';
  mode: 'light' | 'dark';
  cssVars: string; // Injecté dans <style>
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  children,
  variant = 'mosaix',
  mode = 'light',
  tenantOverrides,
}: {
  children: ReactNode;
  variant?: 'mosaix' | 'ijideals';
  mode?: 'light' | 'dark';
  tenantOverrides?: Partial<ExtendedDesignTokens>;
}) {
  const tokens = useMemo(
    () => resolveTheme(variant, tenantOverrides),
    [variant, tenantOverrides]
  );
  const cssVars = useMemo(() => tokensToCssVars(tokens), [tokens]);

  return (
    <ThemeContext.Provider value={{ tokens, variant, mode, cssVars }}>
      <style dangerouslySetInnerHTML={{ __html: cssVars }} />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
```

---

## 5. Accessibilité (A11y) — Exigences Non-Négociables

### 5.1 Checklist par Composant

| Exigence | Niveau | Composants Concernés |
|----------|--------|---------------------|
| **Focus visible** | WCAG 2.4.7 | Tous les interactifs |
| **Focus trap** (modal/drawer) | WCAG 2.4.3 | `Modal`, `Drawer`, `Dialog` |
| **ARIA roles/props** | WCAG 4.1.2 | Tous |
| **Contraste** (4.5:1 texte, 3:1 UI) | WCAG 1.4.3/1.4.11 | Tous (via tokens) |
| **Reduced motion** | WCAG 2.3.3 | Tous animés |
| **Keyboard navigation** | WCAG 2.1.1 | Tous interactifs |
| **Labels accessibles** | WCAG 1.3.1/4.1.2 | Inputs, boutons icon-only |
| **Live regions** | WCAG 4.1.3 | `Toast`, `Alert`, `Progress`, `LoadingSpinner` |
| **Error identification** | WCAG 3.3.1/3.3.3 | Formulaires |

### 5.2 Patterns Obligatoires

```typescript
// Focus trap hook (réutilisable)
export function useFocusTrap(enabled: boolean, containerRef: RefObject<HTMLElement>) {
  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    if (!container) return;
    // ... implémentation focus trap
  }, [enabled, containerRef]);
}

// Skip link (global)
export function SkipLink() {
  return (
    <a href="#main-content" className="sr-only focus:not-sr-only fixed top-4 left-4 z-50 px-4 py-2 bg-primary text-on-primary rounded">
      Aller au contenu principal
    </a>
  );
}
```

---

## 6. Architecture du Package UI

### 6.1 Structure des Dossiers

```
packages/ui/
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── .eslintrc.cjs
├── .prettierrc
├── src/
│   ├── index.ts                    # Barrel export principal
│   ├── tokens/
│   │   ├── design-tokens.extended.ts
│   │   ├── base.tokens.ts          # Valeurs neutres fallback
│   │   └── index.ts
│   ├── themes/
│   │   ├── mosaix.tokens.ts
│   │   ├── ijideals.tokens.ts
│   │   ├── theme-resolver.ts
│   │   ├── ThemeProvider.tsx
│   │   ├── useTheme.ts
│   │   └── index.ts
│   ├── lib/
│   │   ├── variants.ts             # cva helpers
│   │   ├── cn.ts                   # clsx + tailwind-merge
│   │   ├── focus-trap.ts
│   │   ├── portal.ts
│   │   ├── polymorphic.ts
│   │   └── index.ts
│   ├── components/
│   │   ├── layout/
│   │   │   ├── Container.tsx
│   │   │   ├── Grid.tsx
│   │   │   ├── Flex.tsx / Stack.tsx
│   │   │   ├── Section.tsx
│   │   │   ├── Sidebar.tsx
│   │   │   ├── Header.tsx
│   │   │   ├── Footer.tsx
│   │   │   └── index.ts
│   │   ├── surfaces/
│   │   │   ├── Card.tsx
│   │   │   ├── GlassCard.tsx
│   │   │   ├── Surface.tsx
│   │   │   ├── Panel.tsx
│   │   │   ├── Modal.tsx
│   │   │   ├── Drawer.tsx
│   │   │   ├── Popover.tsx
│   │   │   ├── Tooltip.tsx
│   │   │   └── index.ts
│   │   ├── navigation/
│   │   │   ├── Tabs.tsx
│   │   │   ├── Breadcrumb.tsx
│   │   │   ├── Pagination.tsx
│   │   │   ├── Stepper.tsx
│   │   │   ├── NavItem.tsx
│   │   │   ├── SidebarNav.tsx
│   │   │   ├── UserMenu.tsx
│   │   │   └── index.ts
│   │   ├── data-display/
│   │   │   ├── Table.tsx
│   │   │   ├── DataGrid.tsx
│   │   │   ├── List.tsx / ListItem.tsx
│   │   │   ├── Avatar.tsx
│   │   │   ├── Badge.tsx
│   │   │   ├── Chip.tsx
│   │   │   ├── Tag.tsx
│   │   │   ├── Stat.tsx
│   │   │   ├── Progress.tsx
│   │   │   ├── Skeleton.tsx
│   │   │   ├── EmptyState.tsx
│   │   │   ├── ErrorState.tsx
│   │   │   └── index.ts
│   │   ├── forms/
│   │   │   ├── Button.tsx
│   │   │   ├── IconButton.tsx
│   │   │   ├── Input.tsx
│   │   │   ├── Textarea.tsx
│   │   │   ├── Select.tsx
│   │   │   ├── Checkbox.tsx
│   │   │   ├── Radio.tsx / RadioGroup.tsx
│   │   │   ├── Switch.tsx
│   │   │   ├── Slider.tsx
│   │   │   ├── DatePicker.tsx
│   │   │   ├── FileUpload.tsx
│   │   │   ├── FormField.tsx
│   │   │   ├── FormSection.tsx
│   │   │   ├── FormActions.tsx
│   │   │   └── index.ts
│   │   ├── feedback/
│   │   │   ├── Alert.tsx
│   │   │   ├── Toast.tsx
│   │   │   ├── Notification.tsx
│   │   │   ├── Dialog.tsx
│   │   │   ├── ConfirmationDialog.tsx
│   │   │   ├── LoadingSpinner.tsx
│   │   │   ├── LoadingOverlay.tsx
│   │   │   ├── ProgressBar.tsx
│   │   │   └── index.ts
│   │   ├── typography/
│   │   │   ├── Heading.tsx
│   │   │   ├── Text.tsx
│   │   │   ├── Label.tsx
│   │   │   ├── Code.tsx
│   │   │   ├── Blockquote.tsx
│   │   │   ├── Link.tsx
│   │   │   └── index.ts
│   │   ├── media/
│   │   │   ├── Image.tsx
│   │   │   ├── Icon.tsx
│   │   │   └── index.ts
│   │   └── utilities/
│   │       ├── Portal.tsx
│   │       ├── FocusTrap.tsx
│   │       ├── ClickOutside.tsx
│   │       └── index.ts
│   ├── hooks/
│   │   ├── useTheme.ts
│   │   ├── useBreakpoint.ts
│   │   ├── useReducedMotion.ts
│   │   ├── useFocusTrap.ts
│   │   ├── usePortal.ts
│   │   └── index.ts
│   └── styles/
│       ├── globals.css             # Reset + variables CSS injection point
│       ├── utilities.css           # Classes utilitaires partagées
│       └── index.ts
├── stories/                        # Storybook stories
│   ├── *.stories.tsx
│   └── .storybook/
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── a11y/
│   └── visual/
└── docs/
    ├── getting-started.md
    ├── theming.md
    ├── components/
    └── accessibility.md
```

### 6.2 Exports Publics (index.ts)

```typescript
// packages/ui/src/index.ts
// === Tokens & Themes ===
export * from './tokens/index.js';
export * from './themes/index.js';

// === Lib Utilities ===
export * from './lib/index.js';

// === Hooks ===
export * from './hooks/index.js';

// === Components ===
export * from './components/layout/index.js';
export * from './components/surfaces/index.js';
export * from './components/navigation/index.js';
export * from './components/data-display/index.js';
export * from './components/forms/index.js';
export * from './components/feedback/index.js';
export * from './components/typography/index.js';
export * from './components/media/index.js';
export * from './components/utilities/index.js';

// === Styles ===
export { globalsCss } from './styles/globals.css.js';
export { utilitiesCss } from './styles/utilities.css.js';
```

---

## 7. Intégration avec l'Existant

### 7.1 Migration depuis `@mosaix/shell-renderer`

Les composants existants dans `shell-renderer` seront **dépréciés** au profit du package UI :

| Composant Existant | Remplacement UI Package | Notes |
|--------------------|------------------------|-------|
| `renderPrimarySidebar` | `<Sidebar variant="primary" />` | Props: `items`, `activeRoute`, `user` |
| `renderSecondarySidebar` | `<Sidebar variant="secondary" />` | Props: `groups`, `activeRoute` |
| `renderAuthButtons` | `<HeaderActions variant="auth" />` | Nouveau composant |
| `renderUserSwitcherWidget` | `<UserMenu />` | Props: `user`, `items` |
| `PRIMARY_RAIL_SHARED_CSS` | Inclus dans `globals.css` | Variables CSS `--ui-*` |
| `glass-card` classes | `<GlassCard />` | Composant complet |
| `renderBacPage` | `<BacPageLayout />` | Composition de Header + Sidebars + Main |

### 7.2 Dépendances du Package UI

```json
// packages/ui/package.json
{
  "name": "@ijideals/ui",
  "version": "0.1.0",
  "private": true,
  "main": "./dist/index.js",
  "module": "./dist/index.mjs",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.mjs",
      "require": "./dist/index.js"
    },
    "./styles/globals.css": "./dist/styles/globals.css",
    "./styles/utilities.css": "./dist/styles/utilities.css"
  },
  "scripts": {
    "build": "tsc --build && vite build",
    "dev": "vite build --watch",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint src --ext .ts,.tsx",
    "typecheck": "tsc --noEmit",
    "storybook": "storybook dev -p 6006",
    "build-storybook": "storybook build"
  },
  "peerDependencies": {
    "react": ">=18.2.0",
    "react-dom": ">=18.2.0"
  },
  "dependencies": {
    "@mosaix/contracts": "workspace:*",
    "@mosaix/theme": "workspace:*",
    "@mosaix/support": "workspace:*",
    "class-variance-authority": "^0.7.0",
    "clsx": "^2.1.0",
    "tailwind-merge": "^2.2.0",
    "lucide-react": "^0.300.0"
  },
  "devDependencies": {
    "@types/react": "^18.2.0",
    "@types/react-dom": "^18.2.0",
    "typescript": "^5.3.0",
    "vite": "^5.0.0",
    "vitest": "^1.0.0",
    "@testing-library/react": "^14.0.0",
    "@testing-library/jest-dom": "^6.0.0",
    "axe-core": "^4.8.0",
    "storybook": "^7.6.0",
    "@storybook/react": "^7.6.0",
    "@storybook/addon-a11y": "^7.6.0"
  }
}
```

### 7.3 Configuration ESLint Boundaries

```javascript
// packages/ui/.eslintrc.cjs
module.exports = {
  root: true,
  extends: ['@mosaix/eslint-config'],
  rules: {
    // UI package NE doit PAS importer de BACs métier
    '@mosaix/boundaries/enforce': [
      'error',
      {
        allow: [
          '@mosaix/contracts',
          '@mosaix/theme',
          '@mosaix/support',
          '@mosaix/navigation', // ViewModels seulement
        ],
        deny: [
          '@ijideals/*',      // Pas de BACs iJideals
          '@mosaix/*/domain', // Pas de domain
          '@mosaix/*/application', // Pas d'application
        ],
      },
    ],
  },
};
```

---

## 8. Plan de Livraison (Phases)

### Phase 1 — Fondations (Semaine 1-2)
- [ ] Structure du package (`packages/ui/`)
- [ ] Tokens étendus + Theme Provider + Résolution variants
- [ ] `globals.css` + variables CSS `--ui-*`
- [ ] Utilitaires : `cn`, `cva`, `polymorphic`, `focus-trap`, `portal`
- [ ] Configuration build (tsc + vite), lint, test, storybook
- [ ] CI : typecheck, lint, tests unitaires, a11y (axe-core)

### Phase 2 — Composants P0 Layout & Surfaces (Semaine 2-3)
- [ ] `Container`, `Grid`, `Flex`, `Stack`, `Section`
- [ ] `Sidebar` (primary/secondary/drawer), `Header`, `Footer`
- [ ] `Card`, `GlassCard`, `Surface`, `Panel`
- [ ] `Modal`, `Drawer`, `Popover`, `Tooltip`
- [ ] Tests a11y : focus trap, ARIA, keyboard nav

### Phase 3 — Composants P0 Navigation & Data Display (Semaine 3-4)
- [ ] `Tabs`, `Breadcrumb`, `Pagination`, `Stepper`, `NavItem`, `SidebarNav`, `UserMenu`
- [ ] `Table`, `DataGrid`, `List`, `Avatar`, `Badge`, `Chip`, `Tag`, `Stat`, `Progress`, `Skeleton`, `EmptyState`, `ErrorState`
- [ ] Storybook stories pour chaque composant

### Phase 4 — Composants P0 Forms & Feedback (Semaine 4-5)
- [ ] `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Checkbox`, `Radio`, `Switch`, `Slider`, `DatePicker`, `FileUpload`, `FormField`, `FormSection`, `FormActions`
- [ ] `Alert`, `Toast`, `Notification`, `Dialog`, `ConfirmationDialog`, `LoadingSpinner`, `LoadingOverlay`, `ProgressBar`
- [ ] Intégration `react-hook-form` / `zod` via `FormField`

### Phase 5 — Composants P1 + Documentation (Semaine 5-6)
- [ ] `Typography` (Heading, Text, Label, Code, Blockquote, Link)
- [ ] `Media` (Image, Icon)
- [ ] `Utilities` (Portal, FocusTrap, ClickOutside)
- [ ] Documentation complète (getting-started, theming, components, accessibility)
- [ ] Migration guide depuis `shell-renderer`

### Phase 6 — Adoption & Migration (Semaine 6-8)
- [ ] Remplacement dans `shell-renderer` (dépréciation)
- [ ] Adoption dans `@ijideals/commerce`, `@ijideals/portfolio`, apps MosaiX
- [ ] Audit visuel cohérence MosaiX vs iJideals
- [ ] Performance bundle size, tree-shaking

---

## 9. Décisions Architecturales Clés (ADR)

| ADR | Décision | Justification |
|-----|----------|---------------|
| **ADR-UI-001** | Package UI = `@ijideals/ui` (BAC) | Namespace cohérent, isolation via boundaries |
| **ADR-UI-002** | React 18 + TypeScript only | Stack unifié, pas de multi-framework |
| **ADR-UI-003** | Tokens étendus basés sur `DesignTokens` existant | Réutilisation, compatibilité `@mosaix/theme` |
| **ADR-UI-004** | Deux theme variants (MosaiX / iJideals) | Identités distinctes, fondation commune |
| **ADR-UI-005** | `class-variance-authority` pour variants | Type-safe, performant, standard de facto |
| **ADR-UI-006** | Polymorphic `as` prop sur tous composants | Flexibilité sémantique (button vs a) |
| **ADR-UI-007** | Aucune logique métier dans UI package | Respect boundaries BAC, réutilisabilité maximale |
| **ADR-UI-008** | CSS-in-JS via variables CSS (Tailwind + `--ui-*`) | Performant, themable, pas de runtime CSS-in-JS |
| **ADR-UI-009** | Storybook + Vitest + axe-core pour qualité | Visual regression, a11y automatisé, tests unitaires |
| **ADR-UI-010** | Migration progressive depuis `shell-renderer` | Zéro breaking change, adoption incrémentale |

---

## 10. Métriques de Succès

| Métrique | Cible |
|----------|-------|
| **Couverture tests** | > 90% (unit + a11y) |
| **Bundle size (gz)** | < 50 KB base + tree-shaking |
| **Accessibilité** | 0 violations axe-core (AA) |
| **Storybook coverage** | 100% composants P0 |
| **TypeScript strict** | 0 `any`, 0 `@ts-ignore` |
| **Adoption** | 100% nouveaux BACs utilisent `@ijideals/ui` |
| **Migration** | `shell-renderer` déprécié en 8 semaines |

---

## 11. Annexes

### 11.1 Références Croisées (Contrats Transversaux Réutilisables)

| Contrat | Package | Usage dans UI Package |
|---------|---------|----------------------|
| `DesignTokens` | `@mosaix/contracts` | Base tokens, extension |
| `WidgetContract` | `@mosaix/contracts` | `DataGrid` renderItem, `SidebarNav` items |
| `ExperienceContract` | `@mosaix/contracts` | `Tabs`, `Stepper` configuration |
| `CompositionContext` | `@mosaix/contracts` | `Modal`, `Drawer`, `Popover` context |
| `LayoutContract` | `@mosaix/contracts` | `Container`, `Grid`, `Section` |
| `NavigationContract` | `@mosaix/contracts` | `SidebarNav`, `Breadcrumb`, `Tabs` |
| `SurfaceContract` | `@mosaix/contracts` | `Card`, `GlassCard`, `Panel` |
| `ContributionContract` | `@mosaix/contracts` | `DataGrid` slots, `Sidebar` slots |

### 11.2 Glossaire des Termes UI

| Terme | Définition |
|-------|------------|
| **Theme Variant** | Overlay de tokens définissant une identité visuelle (MosaiX / iJideals) |
| **Design Tokens** | Valeurs sémantiques (couleurs, espacements, etc.) compilées en variables CSS |
| **Glass Card** | Carte avec effet `backdrop-blur` + transparence, signature visuelle MosaiX |
| **Elevation** | Niveau d'ombre + z-index combiné (0-4) |
| **Polymorphic Component** | Composant acceptant prop `as` pour changer l'élément HTML rendu |
| **Focus Trap** | Piège de focus clavier dans modales/drawers (accessibilité) |

---

*Fin des spécifications. Ce document sert de référence unique pour l'implémentation du package `@ijideals/ui`.*