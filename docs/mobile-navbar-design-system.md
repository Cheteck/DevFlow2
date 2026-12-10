# Mobile Navbar Design System

## Overview

This document defines the mobile navigation drawer component for MosaiX, its hierarchy, interaction patterns, and integration with the shared `@ijideals/ui` design system.

---

## 1. Hierarchy & Component Structure

| Component | File | Responsibility |
|---|---|---|
| `MobileNavGroup` | `src/shell/navigation/mobile.ts:40` | Container for nav items with same section |
| `MobileNavItem` | `src/shell/navigation/mobile.ts:29` | Individual navigation link, may have children |
| `MobileDrawerPanel` | `src/shell/navigation/mobile.ts:89` | Full drawer markup: header, nav list, theme toggle, footer |
| `renderMobileNavStyles` | `src/shell/navigation/mobile.ts:146` | CSS: 44×44 touch targets, safe-area, focus-visible, reduced motion |
| `renderMobileNavigationClientScript` | `src/shell/navigation/mobile.ts:217` | Client-side controller: LIFO history, submenu toggle, Escape handling, focus return |
| `MobileNavHeader` | Rendered inside `MobileDrawerPanel` | Title, close button, theme toggle |
| `MobileNavFooter` | Rendered inside `MobileDrawerPanel` | Theme radio group (light/dark/system) |

### Panel Identifiers (`MOBILE_PANEL_IDS`)

```ts
export const MOBILE_PANEL_IDS = {
  drawer: "mobile-drawer",
  create: "mobile-create-sheet",
  notifications: "mobile-notifications-sheet",
  palette: "mosaix-cmd-palette",
} as const;
```

Only `#mobile-drawer` is the primary navigation drawer; the others are supplementary sheets.

---

## 2. Safe-Area Handling

The drawer respects mobile safe areas via CSS `env()` values:

| Property | Value | Purpose |
|---|---|---|
| `padding-bottom` | `calc(1rem + env(safe-area-inset-bottom, 0px))` | Bottom inset for notch/home indicator |
| `padding-left` | `max(1rem, env(safe-area-inset-left, 0px))` | Left inset for side cutouts |
| `padding-right` | `max(1rem, env(safe-area-inset-right, 0px))` | Right inset for side cutouts |
| `padding-bottom` (footer) | `env(safe-area-inset-bottom, 0px)` | Bottom bar safe area |
| `padding-left/right` (footer) | `env(safe-area-inset-left/right, 0px)` | Footer side insets |

The backdrop and sheet are `fixed inset-0` and `z-[100]`; content inside the sheet uses the above paddings to avoid clipping.

---

## 3. Scroll Behavior

- The drawer container (`mx-nav-sheet`) has `overflow-y: auto` with `overscroll-behavior: contain`
- `overflow-x: hidden` prevents horizontal scrolling
- `max-height: min(85vh, 44rem)` caps drawer height
- Content sections are separated by `margin-top: 1rem` (between `.mx-nav-section`)
- Submenus have `margin: .25rem 0 .5rem 1rem` with a left border delimiter

---

## 4. Interaction Flow

### 4.1 Opening the Drawer

- Trigger: `[data-overlay-trigger="mobile-drawer"]` (header button, sidebar item, or FAB)
- The overlay controller (`createOverlayController`) adds `aria-hidden="false"` + `data-overlay-backdrop` + opens the sheet
- Focus is **trapped** inside the drawer via the overlay manager

### 4.2 Keyboard Navigation (Inside Drawer)

| Key | Action |
|---|---|
| `Tab` | Moves focus forward within the drawer; focus-visible ring (`2px solid #c9a4ff`, `2px` offset) appears |
| `Shift+Tab` | Moves focus backward |
| `Escape` | Closes the drawer (`window.setOverlayOpen(menu, btn, false)`), returns focus to the trigger element |
| `ArrowRight` on submenu parent | Opens submenu, focus moves to first child item; `aria-expanded="true"` set on parent button |
| `ArrowLeft` on submenu | Closes submenu, focus returns to parent button; `aria-expanded="false"` set |

### 4.3 Submenu Interaction

- Parent item has `data-mx-submenu-toggle` and `aria-controls="mx-submenu-{id}"`
- Clicking the parent toggles the submenu `<ul>` visibility
- Submenu contains a "Back" button (`data-mx-submenu-back`) that returns focus to the parent item
- Submenu items are regular `mx-nav-hit` links with 44×44 minimum touch target

### 4.4 Back Button Handling

- **Browser Back**: When the drawer is open, the browser back button closes the drawer (overlay manager intercepts `popstate` and focuses the trigger instead of navigating away)
- **In-drawer "Back" button**: Submenu back button (`<span>Retour</span>`) returns focus to the parent item and closes the submenu
- Focus return after any close operation goes to the original trigger element

### 4.5 Escape Key

- Pressing `Escape` while the drawer is open fires the overlay close handler
- The client script (`shell-client-scripts.ts:495-503`) also handles `Escape` for the user menu and command palette
- After close, focus is explicitly returned to the element that triggered the drawer

---

## 5. Focus Trap & Return

- The overlay controller enforces a **focus trap**: `focusin` events outside the drawer (on the backdrop) are absorbed; focus is looped to the first focusable element inside the drawer
- When the drawer closes, focus is **returned** to the trigger element via `document.activeElement = trigger` (managed by the overlay controller)
- If the trigger is no longer in the DOM (e.g., page navigation), focus lands on the first `mx-nav-hit` element in the drawer

---

## 6. Touch Target Size

All interactive elements must meet **44×44 px minimum**:

| Selector | Minimum dimension |
|---|---|
| `.mx-nav-hit` | `min-height: 44px; min-width: 44px` |
| `.mx-nav-close`, `.mx-nav-back` | `width: 100%; padding: .625rem .75rem` (meets 44px vertically; width fills container) |
| `.mx-nav-link` | `width: 100%; padding: .625rem .75rem` |
| `.mx-nav-theme-option` | `justify-content: center; text-align: center; border: 1px solid` (min 44px via grid layout) |
| Submenu back button | `material-symbols-outlined` + label text in 44px hit area |

The CSS rule `.mx-nav-hit { min-height:44px; min-width:44px }` is the single source of truth; any element receiving this class automatically meets the criterion.

---

## 7. Reference: Shared Design System (`@ijideals/ui`)

The following tokens and components from `@ijideals/ui` are referenced or should be integrated:

| Token Category | Usage in Mobile Navbar |
|---|---|
| `color-surface-container-high` | Drawer background (`var(--color-surface-container-high, #1b1b1f)`) |
| `color-on-surface` | Primary text color (`var(--color-on-surface, #f5f5f5)`) |
| `color-primary` | Accent color (`var(--color-primary, #c9a4ff)`) |
| `color-primary-container` | Active link background (`var(--color-primary-container, rgba(201,164,255,.14))`) |
| `color-on-primary` | Active link text (`var(--color-on-primary, #1b1b1f)`) |
| `color-outline-variant` | Border color for interactive elements (`var(--color-outline-variant, #49464f)`) |
| `radius-1.5rem` | Drawer corner radius (`border-radius:1.5rem`) |
| `transition-.2s` | Focus-visible and state transitions |

> **Note:** The mobile drawer currently uses CSS custom properties. A future refactor should replace hardcoded values with `@ijideals/ui` token imports (e.g., `import { colorOnSurface } from '@ijideals/ui/tokens'`), but the current architecture uses `var(--color-...)` fallbacks for gradual adoption.

---

## 8. Needed UI Elements (Checklist)

- [x] `MobileNavGroup` interface — defined in `mobile.ts`
- [x] `MobileNavItem` interface — defined in `mobile.ts`
- [x] `renderMobileDrawerPanel` — renders header, nav, footer, theme toggle
- [x] `renderMobileNavStyles` — 44×44 targets, safe-area, focus-visible
- [x] `renderMobileNavigationClientScript` — Escape, submenu, focus return
- [x] `MOBILE_PANEL_IDS` — canonical IDs, single-drawer guarantee (ADR-0022)
- [ ] Integrate `@ijideals/ui` tokens to replace `var(--color-...)` fallbacks
- [ ] Add TypeScript types for `MobileDrawerPanelOptions` (already present)
- [ ] Write unit tests for `renderMobileNavStyles` output (safe-area presence, 44px minima)
- [ ] Verify Escape key closes drawer and returns focus (already in `shell-client-scripts.ts`)
- [ ] Confirm submenu "Back" button returns focus to parent item

---

## 9. ADR References

- **ADR-0022**: Single canonical mobile drawer — only one `#mobile-drawer` per page; `toggleMobileDrawer` is a global singleton
- **ADR-0011**: Build emits to `.mosaix/build`; packages published to `dist/`; aliases `@mosaix/*` resolved via `tsconfig.json`

---

*Document generated from codebase analysis of `src/shell/navigation/mobile.ts`, `src/shell/client/shell-client-scripts.ts`, and the `@ijideals/ui` design system.*