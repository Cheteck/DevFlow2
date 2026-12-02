/**
 * Header desktop unique (D08) — source unique de la barre supérieure SSR.
 *
 * Responsabilité : assembler les contrôles de navigation dans un ordre stable
 * (marque/accueil → navigation secondaire → recherche → notifications →
 * préférences → profil). Aucune décision d'accès n'est prise ici : le
 * ViewModel et le `SsrAuthContext` sont fournis par le composition root.
 */

import type { ThemeMode } from "@mosaix/contracts";
import { escapeHtml } from "@mosaix/support";
import type { UserProfile, SpaceProfile } from "../profiles.js";
import type { SsrAuthContext } from "../ssr-auth-context.js";
import {
  renderAuthButtons,
  renderUserSwitcherWidget,
  renderHeaderSearchAndDevControls,
} from "../renderer.js";
import type { ShellPrimaryNavViewModel } from "../config/view-models.js";
import { renderThemeSwitch } from "./theme-switch.js";

export interface ShellHeaderBreadcrumb {
  category?: string;
  label: string;
}

export interface ShellHeaderContext {
  activeMode: ThemeMode;
  nav: UserProfile;
  auth: SsrAuthContext;
  currentSpace?: SpaceProfile | string | null;
  requestUrl: string;
  currentUrl: string;
  /** Titre principal de la page (un seul `<h1>` par page). */
  title: string;
  /** Ligne secondaire affichée sous le titre (statut de cluster, etc.). */
  eyebrow?: string;
  breadcrumb?: ShellHeaderBreadcrumb;
  primaryNav?: ShellPrimaryNavViewModel;
}

/**
 * CSS partagé du header et des overlays — servi une seule fois par
 * `getSharedStyles()` (`src/host.ts`). Aucune règle Tailwind CDN, aucun
 * `getBoundingClientRect()` au scroll : le repli est purement CSS.
 */
export const SHELL_NAV_SHARED_CSS = `
  .shell-header { container-type: inline-size; }
  .shell-header a:focus-visible,
  .shell-header button:focus-visible,
  .shell-header input:focus-visible,
  .shell-header select:focus-visible,
  .shell-header [tabindex]:focus-visible,
  .mosaix-overlay a:focus-visible,
  .mosaix-overlay button:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }
  .shell-header [aria-disabled="true"],
  .shell-header button:disabled { opacity: .45; cursor: not-allowed; }
  .shell-header h1, .shell-header [id], .shell-header main {
    scroll-margin-top: 4.5rem;
  }
  .shell-nav-menu { transition: opacity .15s ease-out, transform .15s ease-out; }
  @media (prefers-reduced-motion: reduce) {
    .shell-nav-menu, .shell-header *, .mosaix-overlay * {
      animation-duration: .01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: .01ms !important;
      scroll-behavior: auto !important;
    }
  }
`;

function renderPreferences(inline: boolean, activeMode: ThemeMode = "system"): string {
  const cls = inline
    ? "hidden xl:flex items-center gap-1"
    : "flex items-center gap-1";
  const button =
    "px-2 py-1 rounded-lg min-h-[28px] text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer";
  return `
    <div class="${cls}" ${inline ? "" : 'role="group" aria-label="Langue et thème"'}>
      <div class="flex items-center gap-0.5" role="group" aria-label="Langue de l'interface">
        <button type="button" data-locale="fr" onclick="setLocale('fr')" class="${button}" aria-pressed="false">FR</button>
        <button type="button" data-locale="en" onclick="setLocale('en')" class="${button}" aria-pressed="false">EN</button>
        <button type="button" data-locale="ar" onclick="setLocale('ar')" class="${button}" aria-pressed="false">AR</button>
      </div>
      <span class="h-5 w-px bg-outline-variant/20" aria-hidden="true"></span>
      ${renderThemeSwitch({ activeMode, variant: inline ? "icon" : "compact" })}
    </div>
  `;
}

/**
 * Rend la barre supérieure. `title` est le seul h1 de la page : les pages
 * appelantes ne doivent donc pas en émettre un second dans leur contenu.
 */
export function renderShellHeader(ctx: ShellHeaderContext): string {
  const isAnonymous = ctx.auth.kind === "anonymous";
  const breadcrumb = ctx.breadcrumb;

  const heading = breadcrumb
    ? `<nav aria-label="Fil d'Ariane" class="flex items-center gap-2 text-xs text-on-surface-variant min-w-0">
        <a href="/" class="hover:text-on-surface transition font-semibold flex items-center gap-1 shrink-0" aria-label="Accueil MosaiX">
          <span class="material-symbols-outlined text-sm text-primary" aria-hidden="true">home</span>
          <span class="hidden sm:inline">Accueil</span>
        </a>
        <span class="text-outline-variant/40" aria-hidden="true">/</span>
        ${breadcrumb.category ? `<span class="truncate hidden md:inline font-medium">${escapeHtml(breadcrumb.category)}</span><span class="text-outline-variant/40 hidden md:inline" aria-hidden="true">/</span>` : ""}
        <h1 class="font-bold text-sm text-on-surface truncate" aria-current="page">${escapeHtml(breadcrumb.label)}</h1>
      </nav>`
    : `<div class="flex flex-col min-w-0">
        ${ctx.eyebrow ? `<p class="text-[11px] font-semibold text-on-surface-variant truncate">${escapeHtml(ctx.eyebrow)}</p>` : ""}
        <h1 class="font-bold text-sm sm:text-base text-on-surface truncate">${escapeHtml(ctx.title)}</h1>
      </div>`;

  return `
  <header class="shell-header h-14 sticky top-0 z-40 bg-surface/85 backdrop-blur-2xl border-b border-outline-variant/20 px-3 sm:px-6 flex items-center justify-between gap-2 select-none">
    <div class="flex items-center gap-2 min-w-0 flex-1">
      <button type="button" onclick="toggleMobileDrawer(this)" class="md:hidden p-2 min-h-[40px] min-w-[40px] rounded-xl hover:bg-surface-variant/40 transition text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0" title="Menu principal" aria-label="Ouvrir le menu principal" aria-controls="mobile-drawer" aria-expanded="false">
        <span class="material-symbols-outlined text-lg" aria-hidden="true">menu</span>
      </button>
      <button type="button" onclick="toggleSecondarySidebar(this)" class="hidden lg:flex p-2 min-h-[36px] min-w-[36px] rounded-xl hover:bg-surface-variant/40 transition text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0" title="Masquer / afficher le panneau latéral" aria-label="Masquer ou afficher le panneau latéral" aria-controls="mosaix-secondary-sidebar" aria-expanded="true" data-shell-secondary-toggle>
        <span class="material-symbols-outlined text-lg" aria-hidden="true">menu_open</span>
      </button>
      <a href="/" class="md:hidden w-9 h-9 rounded-xl bg-gradient-to-tr from-primary via-primary-hover to-secondary flex items-center justify-center shrink-0 shadow-md shadow-primary/25" aria-label="MosaiX — Accueil">
        <span class="material-symbols-outlined text-lg text-surface-container-lowest" aria-hidden="true">auto_awesome</span>
      </a>
      ${heading}
    </div>

    <div class="flex items-center gap-1.5 sm:gap-2 min-w-0">
      ${renderHeaderSearchAndDevControls()}
      <!-- Accessible Global Search -->
      <div class="hidden lg:flex items-center gap-2" role="search" aria-label="Recherche globale">
        <div class="relative flex items-center">
          <span class="material-symbols-outlined absolute left-2.5 text-on-surface-variant/60 text-base pointer-events-none" aria-hidden="true">search</span>
          <input
            type="search"
            id="global-search-input"
            placeholder="Rechercher..."
            class="pl-9 pr-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant/20 text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary/40 transition-all w-48 xl:w-64"
            aria-label="Saisir votre recherche"
          />
        </div>
      </div>

      <button type="button" onclick="toggleMobileNotificationsSheet(this)" class="hidden lg:flex p-2 min-h-[36px] min-w-[36px] rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer relative" title="Notifications" aria-label="Afficher les notifications" aria-controls="mobile-notifications-sheet" aria-expanded="false" role="button">
        <span class="material-symbols-outlined text-lg" aria-hidden="true">notifications</span>
      </button>

      <div class="relative hidden lg:block xl:hidden" data-shell-dropdown="header-preferences">
        <button type="button" id="header-preferences-button" onclick="toggleHeaderPreferences(this)" class="flex items-center gap-1.5 p-2 min-h-[36px] rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer" aria-label="Préférences (langue et thème)" aria-controls="header-preferences-menu" aria-expanded="false" aria-haspopup="true">
          <span class="material-symbols-outlined text-lg" aria-hidden="true">tune</span>
          <span class="text-xs font-semibold hidden 2xl:inline">Préférences</span>
        </button>
        <div id="header-preferences-menu" class="shell-nav-menu absolute right-0 top-full mt-2 hidden flex-col gap-2 p-2 rounded-2xl border border-outline-variant/25 bg-surface-container-high shadow-2xl z-50" data-shell-dropdown-panel>
          ${renderPreferences(false, ctx.activeMode)}
        </div>
      </div>

      ${renderPreferences(true, ctx.activeMode)}

      ${
        isAnonymous
          ? renderAuthButtons(ctx.requestUrl || ctx.currentUrl || "/")
          : renderUserSwitcherWidget(ctx.nav, ctx.currentSpace)
      }
    </div>
  </header>
  `;
}
