---
title: Shared UI package audit & integration plan — t_71340eb4
package: @ijideals/ui (v0.1.0)
packageLocation: E:/Projets/devflow/packages/ui
auditDate: 2026-11-27
---

## Executive Summary

The `@ijideals/ui` package provides:

* Lightweight React component system (ESM-first, TypeScript strict)
* 2 named theming variants (`mosaix`, `ijideals`) with dark/light/system modes
* Centralized design tokens (color, space, radius, typography, shadows, z-index, transitions)
* No breaking Shadow DOM injection; theme CSS is applied via standard CSS custom properties

All reviewed iJideals BAC source trees (`cotentin/0/*`, `application/user`, `presentation`), including `mosaix/server` and `owner`, use FROM-TAILWIND utility classes and never import from `@ijideals/ui`. There is no existing migration coroutine.

Recommended approach: adopt `@ijideals/ui` incrementally on new code (Phase 1) and refactor existing components in one or more BACs in Phase 2–4.

## 1. Import Paths (Reference)

### Main entry point
```ts
import * as UI from '@ijideals/ui';
// or just
import UI from '@ijideals/ui';
```

### Tokens & types
```ts
import type { DesignTokens, TokenOverrides } from '@ijideals/ui/tokens';
import { baseTokens } from '@ijideals/ui/tokens';
import type {
  ThemeName, ThemeMode, ComponentSize, ComponentTone,
} from '@ijideals/ui';
```

### Theming
```ts
import type { ResolvedTheme } from '@ijideals/ui/themes';
import { ThemeProvider } from '@ijideals/ui/themes';
import { resolveTheme, resolveMode } from '@ijideals/ui/themes';
```

### Hooks
```ts
import { useTheme, useThemeContext } from '@ijideals/ui/hooks';
import { useFocusTrap } from '@ijideals/ui/hooks';
```

### Utilities
```ts
import { cx } from '@ijideals/ui/lib';
import { getContrast } from '@ijideals/ui/lib/contrast';
import { isEscapeKey, isFocusVisible } from '@ijideals/ui/lib/keyboard';
```

### Components
```ts
import {
  Container, Card, Modal,
  Badge, Progress,
  Button, Input, Select, Checkbox, Switch, FormField, IconButton,
} from '@ijideals/ui/components/forms';

import { Alert, Spinner } from '@ijideals/ui/components/feedback';
import { Label } from '@ijideals/ui/components/typography';

// Optional CSS import (must be applied once per page)
import '@ijideals/ui/styles/globals.css';
```

## 2. Required Provider

### ThemeProvider — MANDATORY

```tsx
import { ThemeProvider, ThemeName, ThemeMode } from '@ijideals/ui/themes';

<ThemeProvider variant="ijideals" mode="light">
  {/* All UI components consume this context */}
  <App>
    <MainContent />
  </App>
</ThemeProvider>
```

Options:
- `variant`: `'mosaix'` (standard blue) | `'ijideals'` (teal/orange warmth)
- `mode`: `'light' | 'dark' | 'system'` (default `'light'`)
- `overrides`: `TokenOverrides` for partial token overrides
- `className`: class applied to root wrapper (default `.ui-theme`)

The React Context exposes:
- `name`: `ThemeName`
- `mode`: `'light' | 'dark'`
- `tokens`: `DesignTokens`
- `cssVars`: already injected via `dangerouslySetInnerHTML` into a `<style />`

**Note:** No React provider is needed for `Container`, `Card`, etc. Only the app/feature level should wrap with `ThemeProvider`.

## 3. Design Token Names & CSS Mapping

| Group | Token | General v. Value (ijideals light) | CSS property |
|---|---|---|---|
| **Colors** | `colors.background` | `'#FAFAFA'` | `--ui-color-background` (`--ui-color-bg` alias) |
| | `colors.surface` | `'#FFFFFF'` | `--ui-color-surface` |
| | `colors.foreground` | `'#171717'` | `--ui-color-foreground` |
| | `colors.primary` | `'#0F766E'` (Teal 700) | `--ui-color-primary` |
| | `colors.primaryHover` | `'#115E59'` | `--ui-color-primary-hover` (`--ui-color-focus` same) |
| | `colors.secondary` | `'#F97316'` (Orange 500) | `--ui-color-secondary` |
| | `colors.danger` | `'#DC2626'` | `--ui-color-danger` |
| | `colors.success` | `'#16A34A'` | `--ui-color-success` |
| | `colors.warning` | `'#F59E0B'` | `--ui-color-warning` |
| | `colors.info` | `'#0D9488'` | `--ui-color-info` |
| | `colors.muted` | `'#737373'` | `--ui-color-muted` |
| | `colors.border` | `'#E5E5E5'` | `--ui-color-border` |
| | `colors.focus` | same as `--ui-color-primary` | `--ui-color-focus` |
| **Scale** | `space.xs` | `'0.25rem'` | `--ui-space-xs` |
| | `space.sm` | `'0.5rem'` | `--ui-space-sm` |
| | `space.md` | `'1rem'` | `--ui-space-md` |
| | `space.lg` | `'1.5rem'` | `--ui-space-lg` |
| | `space.xl` | `'2rem'` | `--ui-space-xl` |
| **Radius** | `radius.sm` | `'0.375rem'` | `--ui-radius-sm` |
| | `radius.md` | `'0.625rem'` | `--ui-radius-md` |
| | `radius.lg` | `'1rem'` | `--ui-radius-lg` |
| | `radius.full` | `'9999px'` | `--ui-radius-full` |
| **Typography** | `fontSize.xs` | `'0.75rem'` | `--ui-font-size-xs` |
| | `fontSize.sm` | `'0.875rem'` | `--ui-font-size-sm` |
| | `fontSize.md` | `'1rem'` | `--ui-font-size-md` |
| | `fontSize.lg` | `'1.125rem'` | `--ui-font-size-lg` |
| | `fontSize.xl` | `'1.25rem'` | `--ui-font-size-xl` |
| **Z-Index** | `zIndex.overlay` | `1000` | `--ui-z-overlay` |
| | `zIndex.modal` | `1100` | `--ui-z-modal` |
| | `zIndex.tooltip` | `1200` | `--ui-z-tooltip` |
| **Shadows** | `shadow.sm` | `'0 1px 2px rgb(0 0 0 / 0.05)'` | `--ui-shadow-sm` |
| | `shadow.md` | `'0 4px 12px rgb(0 0 0 / 0.08)'` | `--ui-shadow-md` |
| | `shadow.lg` | `'0 12px 28px rgb(0 0 0 / 0.12)'` | `--ui-shadow-lg` |
| **Transitions** | `transition.fast` | `'150ms'` | `--ui-transition-fast` (150ms) |
| | `transition.normal` | `'250ms'` | `--ui-transition-normal` (250ms) |

Tailwind utility → DesignToken mapping (for migration guidance):

| Utility | DN | Temp |
|---|---|---|
| `bg-surface-container` / `bg-surface-container-low` | `colors.background`+`surface` | via **custom CSS** (phase 2) |
| `text-on-surface` / `text-on-surface-variant` | `colors.foreground` / `colors.muted` | via **custom CSS** (phase 2) |
| `bg-primary` / `text-primary` | `colors.primary` / `colors.primaryContrast` | via **custom CSS** (phase 2) |
| `border-outline-variant` | `colors.border` | via **custom CSS** (phase 2) |
| `rounded-2xl` | `radius.lg` (0.75rem) ≈ Tailwind `rounded-3xl` | via **custom CSS** (phase 2) |
| `shadow-lg shadow-primary/10` | `shadow.lg` | via **custom CSS inline** (phase 2) |
| `text-xs` | `fontSize.sm` (0.875rem vs 12px) | via **custom CSS** |
| `text-[11px]` | `fontSize.sm` (≈ 0.875rem) | via **custom CSS** |

## 4. Component API — Breaking Differences

### 4.1 Forms — SIGNIFICANT signature changes

**Button**

Before (app usage, not from @ijideals/ui):
```tsx
<Button
  variant="primary" size="medium"
  aria-label="Ajouter"
>
  Ajouter
</Button>
```

After (@ijideals/ui):
```tsx
<Button variant="primary" size="md">
  Ajouter
</Button>
```

| Prop | Before (app layer) | After (@ijideals/ui) | Impact |
|---|---|---|---|
| Prop | `size` | `size` | Value difference: `'medium'` → `'md'` |
| Prop | `aria-label` | `aria-label` | Included |
| New | `loading` | N/A (behaved via `aria-busy`, handled by hook) | Needs `useSubmit` wrapper |
| New | `fullWidth` | `fullWidth` | New, opt-in |

**Input**

Before:
```tsx
<Input
  label="Email"
  hint="Votre adresse email"
  error="Format invalide"
  className="input-bordered"
/>
```

After (@ijideals/ui):
```tsx
<Input
  label="Email"
  hint="Votre adresse email"
  error="Format invalide"
  {/* className not on Input; use FG */}
/>
```

| Prop | Before | After | Impact |
|---|---|---|---|
| Prop | `className` | Non-existent on `Input` | Move to surrounding `FormField`/`fieldset` |
| Info | `status` | `hint` + `error` | Up to 3 helpers, separated |

**Select**

Before:
```tsx
<Select label="Catégorie" options={[]} disabled={false} />
```

After:
```tsx
<Select
  label="Catégorie"
  placeholder="Sélectionnez une catégorie"
  error={error}
  options={[
    { value: 'a', label: 'A', disabled: false },
  ]}
/>
```

| Prop | Before | After | Impact |
|---|---|---|---|
| Option | `options={[{value, label}]}` | `options` | Requires normalized format |
| New | `placeholder` | `placeholder` | Add |
| New | `aria-invalid` handled | `aria-invalid` derived from `error` | More robust |

**Checkbox**

Before:
```tsx
<Checkbox
  label="J'accepte les conditions"
  checked={checked} onChange={setChecked}
/>
```

After:
```tsx
<Checkbox
  label="J'accepte les conditions"
  error={erreurs.cgu}
  indeterminate={indeterminate}
/>
```

| Prop | Before | After | Impact |
|---|---|---|---|
| Props | `checked`/`onChange` | Non-exposed | Wrapping `<input type="checkbox">` needed |

**Switch**

Before:
```tsx
<Switch label="Notifications" checked={notifications} onChange={setNotifications} />
```

After:
```tsx
<Switch
  label="Notifications"
  checked={notifications}
  onCheckedChange={setNotifications}
/>
```

| Prop | Before | After | Impact |
|---|---|---|---|
| Prop | `onChange` | `onCheckedChange` | Rename |
| Prop | `aria-label` | `aria-label` or `aria-labelledby` | Planned via Shadow DOM |

### 4.2 Surfaces — diff surfaces

**Card**

```tsx
<Card as="article" elevation={2} padding="lg">
  {children}
</Card>
```

| Prop | Before (app layer) | After (@ijideals/ui) | Impact |
|---|---|---|---|
| Prop | `elevation` | `elevation` | Compatible (`0..3`) |
| Prop | `p-6`, `p-8` | `padding` | Less granular (`'none' | 'sm' | 'md' | 'lg'`) |

**Modal**

```tsx
<Modal open={open} title="Confirmation" description="Êtes-vous sûr ?" onClose={onClose}>
  {/* body */}
</Modal>
```

| Prop | Before | After | Impact |
|---|---|---|---|
| Prop | `open` | `open` | Compatible |
| Prop | `title` | `title` | Compatible |
| Prop | `description` | `description` | Compatible |
| Prop | `variant` | `variant` | (avoids for current use) |
| New | `size` | `size` | Phase 2 |
| New | `closeLabel` | `closeLabel` | Phase 2 |

### 4.3 Accessibility & Dark Mode

- **Focus management:** `useFocusTrap` and `isFocusVisible` available as primitives. Recommend centralized layer in `shell-renderer`.
- **Contrast:** `getContrast(fg, bg)` available for compliance checks (enforced on secondary dark variants).
- **Dark mode:** mode `'system'` with `watch: true` triggers theme recompute; 150ms transition overhead acknowledged.

## 5. Known Compatibility Risks

### 5.1 Upstream Breaking Change

- No equivalent to the original extended package (no 48 layouts, no custom glass UI). Current apps rely on Tailwind classes (`glass-card`, `bg-surface-container`, `btn-`) that are not provided.
- Migration must be phased; no single-pass drop-in replace is realistic.

### 5.2 App Layer Impact

- Many pages use embedded React hooks (`useEffect`, `onClick`) without an entry hook; this package strictly follows the React hooks contract.
- This will force some app layer code to be wrapped in `useSubmit` and `useAction` helpers or to be restructured.

### 5.3 Dependencies Ambiguity

- `class-variance-authority` is NOT a direct dependency (version as per package inspect).
- `clsx` is included via `lib/cx.js`.
- No extra vendor packages are required.

## 6. Recommended Integration Steps

### Phase 1 – Incremental Adoption (2–4h)

1. **Add ThemeProvider wrapper** at the top level of the target BAC entry point:
   ```tsx
   import { ThemeProvider, ThemeName, ThemeMode } from '@ijideals/ui/themes';
   import '@ijideals/ui/styles/globals.css';

   export const AppRoot = () => (
     <ThemeProvider variant="ijideals" mode="light">
       <App>{/* existing app */}</App>
     </ThemeProvider>
   );
   ```
2. **Replace ONE feature** with new UI components (e.g., an account form in Citadelle):
   - Replace the manual `div` and Tailwind classes with `<Button />`, `<Input />`, `<Switch />`, `<Card />`.
   - Keep `globals.css` import but overlay custom properties if needed.
3. **Run tests and validate** appearance and interactions (including dark mode toggles).
4. **Document** the chosen proportioning pattern for future features in that BAC.

### Phase 2 – Standardization & Code Reuse (2–3d)

1. **Create a BAC-level theme config** (`theme.config.ts`):
   - Centralize `variant: 'ijideals'`, `defaultMode: 'light'`, common `overrides`.
   - Expose via React Context or props to all subcomponents.
2. **Encapsulate Form utilities** around `FormField` + `Button` wrappers to reduce `className` duplication.
3. **Implement a centralized hook** `useThemeConfig` in `shell-renderer` that:
   - Reads the BAC-level config.
   - Provides `ThemeProvider` props to any app.
   - Allows toggling between light/dark/system via a global `useIntentProvider`.
4. **Integrate with the Slot Registry** to define new slots that auto-inject the shared `<ThemeProvider>`
   (e.g., `slot: 'shell.app.sidebar'`).

### Phase 3 – Refactor Legacy Components (3–5d)

1. **Select ONE BAC** for a comprehensive refactor (e.g., Commerce).
   - Replace all manual Tailwind classes referencing `glass-card`, `bg-surface-container`, etc., with `Card` or explicit utility wrappers that bind to `colors.background`, etc.
   - Add visual feedback tests for focus, disabled states, and contrast.
2. **Double-check dark mode** by switching `mode="dark"` on the `ThemeProvider` and validating that the diff parts remain accessible.
3. **Migrate any form patterns** to the new `FormField`/`InputLabel` API and remove custom error/error validation that were duplicated.

### Phase 4 – Architecture Alignment (1–2d)

1. **Move CSS globals into an abstraction** (e.g., `shell_rendered.css` or `theme.css` in `apps/iJideals/frontend/`):
   - This repositions the CSS in the app layer, separating shared tokens (in the package) from tailorings.
2. **Add audit scripts** that auto-report any remaining references to legacy class prefixes (`btn-`, `card-`, `glass-`).
3. **Integrate with the existing account/provisioning pipeline** to ensure new features always import `@ijideals/ui` and do not create isolated Tailwind-heavy components.

## 7. Deliverables

This audit produces:

| Deliverable | Path | Format |
|---|---|---|
| Shared UI package import reference and token inventory | `docs/ui-package-audit-t_71340eb4.md` | Markdown |
| Integration roadmap (Phases 1–4) | Same file (Section 6) | Markdown |

## 8. Notes

- No existing migration documentation was found; this audit constitutes the current baseline.
- While `@mosaix/theme` is used for server-side theme compilation, it does NOT replace the need for `@ijideals/ui` on the browser side.
- Use `test:unit` in `@ijideals/ui` (`pnpm run test:unit`) to validate that new implementations don't break core behavior automatically.
- The package must be exported as public (`pnpm run publish:dry` first).

## 9. Appendix A – Example Single-Feature Refactor

Recommended adoption into `citadel frontend`, sign-in page.