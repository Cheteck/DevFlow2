/**
 * @shell/pages — BAC Workspace Page SSR
 */

import { escapeHtml } from "@mosaix/support";
import type { ThemeMode } from "@mosaix/contracts";
import type { SpaceProfile, UserProfile } from "../profiles.js";
import {
  renderPrimarySidebar,
  renderSecondarySidebar,
  renderMobileDrawer,
  renderMobileBottomNav,
  renderMobileSecondaryNav,
  renderAppsLauncher,
  renderAuthButtons,
  renderUserSwitcherWidget,
  renderUserMenuDrawer,
  renderHeaderSearchAndDevControls,
  renderCommandPaletteModal,
  renderShellToastContainer,
  renderShellConfirmModal,
} from "../renderer.js";
import type { SsrAuthContext } from "../ssr-auth-context.js";
import { getShellClientScripts } from "../client/shell-client-scripts.js";
import { renderThemeSwitch } from "../navigation/theme-switch.js";
import { buildTailwindConfigScript } from "../theme/tailwind-config.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";

export interface BacPageOptions {
  activeMode: ThemeMode;
  sharedStyles: string;
  themeStyle: string;
  matchedApp: {
    id: string;
    name: string;
    route: string;
    category: string;
  };
  currentUser: UserProfile;
  /** Space actif déjà résolu par le pipeline (objet) ou identifiant legacy. */
  currentSpace: SpaceProfile | string | null;
  /** Spaces accessibles au principal pour le sélecteur ; fournie par le pipeline. */
  availableSpaces?: readonly SpaceProfile[];
  renderedContent: string;
  requestUrl?: string;
  /**
   * Discriminated request identity (AUTH-07). Missing = anonymous
   * (fail closed): auth buttons render, never the user menu.
   */
  auth?: SsrAuthContext;
  /**
   * Policy-derived navigation profile (see `buildNavProfile()`). Display
   * only — the route guard stays the enforcement point.
   */
  navProfile?: UserProfile;
  /**
   * Navigation primaire déclarative (projection du composition root).
   * Si fournie, utilisée par renderPrimarySidebar au lieu du calcul local.
   */
  primaryNav?: ShellPrimaryNavViewModel;
  /**
   * Navigation secondaire déclarative (actions contextuelles du BAC actif).
   * Si fournie, utilisée par renderSecondarySidebar au lieu du calcul local.
   */
  secondaryNav?: ShellSecondaryNavViewModel;
}

export function renderBacPage(opts: BacPageOptions): string {
  const {
    activeMode,
    sharedStyles,
    themeStyle,
    matchedApp,
    currentUser,
    currentSpace,
    renderedContent,
    requestUrl,
  } = opts;
  const navbarAuth: SsrAuthContext = opts.auth ?? { kind: "anonymous" };
  const nav = opts.navProfile ?? currentUser;

  // La sidebar secondaire est `fixed` : le workspace réserve sa largeur via
  // une marge. Quand le BAC n'expose aucun contexte (renderSecondarySidebar
  // retourne ""), on ne réserve pas 264 px de vide.
  const secondarySidebar = renderSecondarySidebar(
    nav,
    matchedApp.id,
    requestUrl || matchedApp.route,
    currentSpace,
    opts.secondaryNav,
  );
  const secondarySidebarOffset = secondarySidebar.trim()
    ? "lg:ml-[336px]"
    : "lg:ml-[72px]";

  // Libellé du BAC dans le fil d'Ariane : on préfère le nom d'affichage de la
  // navigation primaire (nom projet, ex. « Gouvernance ») au nom technique du
  // manifeste (ex. « MosaiX Imperia Control Plane & Governance »).
  const activePrimaryItem = opts.primaryNav?.items.find(
    (item) => item.active || item.id === opts.primaryNav?.activeItemId,
  );
  const bacLabel = activePrimaryItem?.label || matchedApp.name;

  // Route courante normalisée en chemin + query : la barre mobile doit savoir
  // qu'on est sur `?view=activity` (et non seulement sur `/solara`) pour
  // centrer son encoche sur l'onglet Activités.
  const currentRoute = (() => {
    const raw = requestUrl || matchedApp.route;
    try {
      const parsed = new URL(raw, "http://localhost");
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return matchedApp.route;
    }
  })();

  // Detect production environment for client-side reload SSE
  const isProductionEnv =
    (process.env.MOSAIX_ENV ?? process.env.NODE_ENV ?? "development") ===
    "production";
  const envMeta = isProductionEnv
    ? '  <meta name="mosaix-env" content="production">\n'
    : '  <meta name="mosaix-env" content="development">\n';

  return `<!DOCTYPE html>
<html class="${activeMode === "dark" ? "dark" : ""}" lang="fr" data-theme-mode="${activeMode}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="MosaiX — plateforme d'applications composables : espaces de travail, boutique, messagerie, gouvernance.">
${envMeta}  <title>${escapeHtml(matchedApp.name)} — MosaiX Experience</title>
  <script src="https://cdn.tailwindcss.com?plugins=forms,container-queries"></script>
  <!-- Source unique de la config Tailwind : src/shell/theme/tailwind-config.ts.
       Les couleurs restent des var(--color-*) (thème sélectionnable à chaud). -->
  ${buildTailwindConfigScript()}
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;700&display=swap">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200" />

  <style>
    ${sharedStyles}
  </style>
  ${themeStyle}

  ${getShellClientScripts()}
  <script>
    (function() {
      try {
        const savedTheme = localStorage.getItem('mosaix_theme_mode');
        if (savedTheme) {
          document.documentElement.setAttribute('data-theme-mode', savedTheme);
          if (savedTheme === 'dark') {
            document.documentElement.classList.add('dark');
          } else {
            document.documentElement.classList.remove('dark');
          }
        }
        const sidebarCollapsed = localStorage.getItem('mosaix_secondary_sidebar_collapsed') === 'true';
        if (sidebarCollapsed) {
          document.documentElement.classList.add('sidebar-collapsed');
        }
      } catch (e) { /* stockage indisponible (navigation privée) : thème et sidebar SSR déjà rendus conservés */ }
    })();
  </script>
</head>
<body class="bg-background text-on-surface min-h-screen font-sans antialiased">

  <a href="#main-content" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[400] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-primary-solid focus:text-on-primary focus:font-bold focus:shadow-lg">Aller au contenu principal</a>

  <div class="flex min-h-screen">
    
    <!-- PRIMARY SIDEBAR (RBAC FILTERED) -->
    ${renderPrimarySidebar(nav, matchedApp.route, currentSpace, opts.primaryNav)}

    <!-- SECONDARY CONTEXTUAL SIDEBAR (PERMISSION FILTERED) -->
    ${secondarySidebar}

    <!-- MOBILE NAVIGATION DRAWER -->
    ${renderMobileDrawer(nav, matchedApp.route, activeMode, opts.primaryNav, opts.secondaryNav)}

    <!-- MAIN WORKSPACE AREA -->
    <div class="main-workspace flex-1 flex flex-col min-w-0 md:ml-[72px] ${secondarySidebarOffset}">
      
      <!-- TOP BAR WITH USER SWITCHER (PRE-PRODUCTION GRADE) -->
      <header class="h-14 sticky top-0 z-40 bg-surface/85 backdrop-blur-2xl border-b border-white/[0.06] px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 select-none">
        <div class="flex items-center gap-2 min-w-0 flex-1">
          <!-- Mobile Menu Trigger: ouvre la navigation contextuelle (sidebar
               secondaire) ; repli sur le tiroir principal si le BAC n'expose
               aucune action contextuelle. -->
          <button onclick="openHeaderContextNav(this)" class="lg:hidden p-2 rounded-xl hover:bg-surface-variant/40 transition text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0" title="Navigation contextuelle" aria-label="Ouvrir la navigation contextuelle" aria-haspopup="dialog" aria-expanded="false" aria-controls="secondary-nav-mobile">
            <span class="material-symbols-outlined text-lg">menu</span>
          </button>

          <!-- Toggle sidebar button -->
          <button onclick="toggleSecondarySidebar()" class="hidden lg:flex p-2 rounded-xl hover:bg-surface-variant/40 transition text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0" title="Masquer / Afficher le panneau latéral">
            <span class="material-symbols-outlined text-lg">view_sidebar</span>
          </button>
          
          <!-- Fil d'Ariane volontairement à deux niveaux : Accueil / {BAC}.
               Pas de catégorie technique (« Modules », « Découverte »…) : elle
               n'apporte rien à l'utilisateur et n'est pas une destination. -->
          <nav aria-label="Fil d'Ariane" class="flex items-center gap-2 text-xs text-on-surface-variant min-w-0">
            <a href="/" class="hover:text-on-surface transition font-semibold flex items-center gap-1 shrink-0">
              <span class="material-symbols-outlined text-sm text-primary">home</span>
              <span class="hidden sm:inline">Accueil</span>
            </a>
            <span class="text-outline-variant/40">/</span>
            <h1 class="font-bold text-sm text-on-surface truncate">${escapeHtml(bacLabel)}</h1>
          </nav>
        </div>

        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
          ${renderAppsLauncher(opts.primaryNav, currentUser)}
          ${renderHeaderSearchAndDevControls()}

          <!-- Dynamic Language Selector -->
          <div class="hidden 2xl:flex items-center gap-0.5 bg-surface-container-low border border-outline-variant/20 p-0.5 rounded-xl text-xs" id="mosaix-lang-selector">
            <button onclick="setLocale('fr')" id="lang-btn-fr" class="px-2 py-1 rounded-lg transition text-on-surface-variant hover:bg-surface-variant/30 font-semibold cursor-pointer">FR</button>
            <button onclick="setLocale('en')" id="lang-btn-en" class="px-2 py-1 rounded-lg transition text-on-surface-variant hover:bg-surface-variant/30 font-semibold cursor-pointer">EN</button>
            <button onclick="setLocale('ar')" id="lang-btn-ar" class="px-2 py-1 rounded-lg transition text-on-surface-variant hover:bg-surface-variant/30 font-semibold cursor-pointer">AR</button>
          </div>

          <div class="hidden 2xl:block h-5 w-px bg-outline-variant/20"></div>

          <!-- Sélecteur de thème canonique, partagé avec tout le shell. -->
          <div class="hidden 2xl:flex items-center">
            ${renderThemeSwitch({ activeMode, variant: "icon" })}
          </div>

          <!-- TEMPORARY: Theme palette switch (preview any themes/ entry in real time).
               Remove with /api/theme/palette, the cookie override in start.ts and
               the setThemePalette block in shell-client-scripts.ts. -->
          <div class="hidden 2xl:flex items-center gap-1 bg-surface-container-low border border-outline-variant/20 p-0.5 pl-2 rounded-xl text-xs" title="Changer de thème (temporaire)">
            <span class="material-symbols-outlined text-sm text-on-surface-variant">palette</span>
            <select id="mosaix-theme-palette" onchange="setThemePalette(this.value)" class="bg-surface-container text-on-surface outline-none cursor-pointer pr-1 max-w-[9rem] rounded-lg border border-transparent hover:border-outline-variant/30 transition" aria-label="Sélecteur de thème">
              <option value="">Thème…</option>
            </select>
          </div>

          <div class="hidden 2xl:block h-5 w-px bg-outline-variant/20"></div>

          <!-- USER SWITCHER WIDGET (authenticated/demo) or AUTH BUTTONS (anonymous) -->
          ${navbarAuth.kind === "anonymous" ? renderAuthButtons(requestUrl || "/") : renderUserSwitcherWidget(navbarAuth.profile, currentSpace)}
        </div>
      </header>

      <!-- CONTENT AREA — le contenu BAC gère ses propres cartes : pas de
           conteneur glass-card supplémentaire ici (évite le card-in-card). -->
      <main id="main-content" tabindex="-1" class="px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8 w-full mx-auto space-y-6">
        ${renderedContent}
      </main>

    </div>
  </div>

  ${renderMobileBottomNav(currentRoute, nav, currentSpace, opts.primaryNav)}
  ${renderMobileSecondaryNav(opts.secondaryNav)}
  ${navbarAuth.kind === "anonymous" ? "" : renderUserMenuDrawer(navbarAuth.profile, currentSpace, opts.availableSpaces)}
  ${renderShellToastContainer()}
  ${renderShellConfirmModal()}
  ${renderCommandPaletteModal(opts.primaryNav, nav)}

  <script>
    // Theme switcher buttons call window.setTheme directly (defined in shell-client-scripts.ts).
    // No local wrapper needed.

    function toggleSecondarySidebar() {
      const isCollapsed = document.documentElement.classList.toggle('sidebar-collapsed');
      localStorage.setItem('mosaix_secondary_sidebar_collapsed', isCollapsed ? 'true' : 'false');
    }

    /**
     * Bouton « menu » de l'en-tête : sur mobile/tablette, il ouvre la
     * navigation contextuelle du BAC actif. Si aucune action n'est exposée,
     * on retombe sur le tiroir de navigation principale (jamais de bouton
     * silencieux).
     */
    function openHeaderContextNav(btn) {
      const panel = document.getElementById('secondary-nav-mobile');
      if (panel && typeof window.toggleSecondaryNavMobile === 'function') {
        window.toggleSecondaryNavMobile(true, btn);
        return;
      }
      window.toggleMobileDrawer();
    }
  </script>
</body>
</html>`;
}
