import { escapeHtml } from "@mosaix/support";
import {
  UserProfile,
  SpaceProfile,
  SPACES_LIST,
} from "./profiles.js";
import { shellRegistry } from "@mosaix/core";
import { apps, renderBacIcon } from "./discovery.js";
import {
  platformFeatureFlags,
  DEFAULT_PLATFORM_FLAGS,
} from "./feature-flags.js";
import { IMPERIA_NAV_SECTIONS } from "./imperia-nav.js";
import "./contextual-actions";

// ─── ViewModels de présentation (Shell autonome, pas de données IJIDeals en dur) ──
import { isNavItemActive } from "./navigation/active.js";
import {
  renderMobileDrawerPanel,
  type MobileNavGroup,
  type MobileNavItem,
} from "./navigation/mobile.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
  ShellNavItemViewModel,
  ShellActionViewModel,
} from "./config/view-models.js";

/**
 * @deprecated Les renderers doivent recevoir un ShellPageContext (ViewModels)
 * plutôt que de lire USER_PROFILES / SPACES_LIST / IMPERIA_NAV_SECTIONS.
 * Ces importations sont conservées pour la rétrocompatibilité pendant la
 * migration progressive vers la configuration déclarative.
 */

/**
 * CSS partagé du rail primaire — source unique embarquée par `getSharedStyles`
 * (`src/start.ts`) sur TOUTES les pages. Indépendant du mode : couleurs via
 * les variables `--color-*` du thème compilé (light/dark).
 *
 * Couvre le bug pré-existant du rail minimisé :
 * - `.no-scrollbar` manquait sur les pages BAC (`renderBacPage` n'inclut pas
 *   `renderHeadBlock`) → scrollbars visibles dans le rail ;
 * - les tooltips absolus débordaient du rail 76px (positionnés au-delà de son
 *   bord droit) dans un conteneur `overflow-y-auto` (axe X → `auto`) → scroll
 *   horizontal + zone vide. Ils sont remplacés par le conteneur fixed unique
 *   `#rail-tooltip`.
 */
export const PRIMARY_RAIL_SHARED_CSS = `
  .no-scrollbar::-webkit-scrollbar { display: none; }
  .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  .rail-tip {
    position: fixed;
    z-index: 200;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-width: 220px;
    padding: 8px 12px;
    border-radius: 12px;
    background: var(--color-surface-container-highest);
    border: 1px solid var(--color-outline-variant);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
    opacity: 0;
    pointer-events: none;
    transform: translateY(-50%) translateX(6px);
    transition: opacity 0.18s ease, transform 0.18s ease;
  }
  .rail-tip-visible {
    opacity: 1;
    transform: translateY(-50%) translateX(0);
  }
  .rail-tip-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--color-on-surface);
    white-space: nowrap;
  }
  .rail-tip-sub {
    font-size: 10px;
    font-weight: 500;
    color: var(--color-primary);
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: reduce) {
    .rail-tip { transition: none; }
  }
`;

/**
 * @deprecated Utiliser ShellUserViewModel.visibleBacIds (projection fournie
 * par le composition root) plutôt que de reconstruire une liste d'autorisation
 * locale. ⚠️ FAIL-SAFE : retourne [] quand allowedBacs est absent — jamais une
 * autorisation positive par défaut. Les 9 BAC IJIDeals en dur ont été retirés
 * pour rendre le Shell autonome (pas de profil/role codé en dur).
 */
function getUserAllowedBacs(user?: UserProfile): string[] {
  if (user && Array.isArray(user.allowedBacs)) {
    return user.allowedBacs;
  }
  return [];
}

/**
 * @deprecated Utiliser ShellUserViewModel.availableActions (projection fournie
 * par le composition root) plutôt que de reconstruire des permissions locales.
 * Retourne [] par défaut (fail-safe).
 */
function getUserPermissions(user?: UserProfile): string[] {
  if (user && Array.isArray(user.permissions)) {
    return user.permissions;
  }
  return [];
}

/**
 * Apps triées selon la séquence explicite d'ids fournis (items du ViewModel
 * de navigation, ou `allowedBacs` du profil en repli) — jamais selon l'ordre
 * de découverte des dossiers. Ids inconnus ignorés, doublons dédupliqués :
 * la liste `apps` ne sert que de réservoir de métadonnées (icône, nom).
 */
function appsInOrder(ids: readonly string[]): typeof apps {
  const byId = new Map<string, (typeof apps)[number]>();
  for (const app of apps) {
    byId.set(app.id, app);
    byId.set(app.id.replace(/^@(?:apps|ijideals)\//, ""), app);
  }
  const seen = new Set<string>();
  const ordered: (typeof apps)[number][] = [];
  for (const rawId of ids) {
    const cleanId = rawId.replace(/^@(?:apps|ijideals)\//, "");
    const app = byId.get(rawId) ?? byId.get(cleanId);
    if (!app || seen.has(app.id)) continue;
    seen.add(app.id);
    ordered.push(app);
  }
  return ordered;
}

// -----------------------------------------------------------------------------
// PRIMARY SIDEBAR RENDERER (FILTERED BY BAC AUTHORIZATION & FEATURE FLAGS)
// -----------------------------------------------------------------------------
export function renderPrimarySidebar(
  user: UserProfile,
  activeRoute: string,
  activeSpace?: SpaceProfile | string | null,
  primaryNav?: ShellPrimaryNavViewModel,
): string {
  if (typeof activeSpace === "string") {
    activeSpace = SPACES_LIST.find((s) => s.id === activeSpace) ?? null;
  }
  // Si un ViewModel de navigation est fourni, l'utiliser (projection fournie
  // par le composition root — aucune autorisation calculée ici).
  // Sinon, comportement historique avec filtrage local (déprécié, voir finding P0).
  let allowedApps: typeof apps;
  if (primaryNav) {
    // Même projection que tiroir mobile et recherche (D03) : l'ordre des
    // items fait foi, `apps` ne fournit que les métadonnées par identifiant.
    allowedApps = appsInOrder(primaryNav.items.map((i) => i.id));
  } else {
    const userBacs = getUserAllowedBacs(user);
    allowedApps = appsInOrder(userBacs).filter((app) => {
      const cleanId = app.id.replace(/^@(?:apps|ijideals)\//, "");
      const flagKey =
        app.featureFlag || `apps.${cleanId}.enabled`;
      return platformFeatureFlags.isEnabledSync(flagKey, true);
    });
  }

  // Determine synchronized identity details for bottom avatar
  const displayAvatar = activeSpace ? activeSpace.avatar : user.avatar;
  const displayLabel = activeSpace ? activeSpace.name : user.name;
  const displayRole = activeSpace
    ? `${activeSpace.badge} Space`
    : user.roleLabel;

  return `
    <div class="hidden md:flex flex-col items-center w-[76px] shrink-0 bg-surface-container-lowest/90 backdrop-blur-2xl border-r border-outline-variant/15 py-5 z-[60] fixed left-0 top-0 h-full shadow-2xl select-none">
      <!-- App Brand Logo & Quick Command Trigger -->
      <a href="/" data-rail-tip="MosaiX Platform" data-rail-sub="Système Décentralisé" aria-label="MosaiX Platform — Système Décentralisé" class="w-11 h-11 rounded-2xl bg-gradient-to-tr from-primary via-primary-hover to-secondary flex items-center justify-center mb-4 shadow-lg shadow-primary/25 hover:scale-105 active:scale-95 transition-all duration-300 relative group/brand border border-primary/20">
        <span class="material-symbols-outlined text-surface-container-lowest font-extrabold text-2xl group-hover:rotate-12 transition-transform">auto_awesome</span>
      </a>

      <!-- Quick Command Trigger Button -->
      <button onclick="if(typeof openCommandPalette==='function'){openCommandPalette();}else{const f=document.getElementById('secondary-sidebar-filter');if(f)f.focus();}" data-rail-tip="Recherche Rapide" data-rail-sub="Raccourci ⌘K" aria-label="Recherche rapide — raccourci ⌘K" class="w-10 h-10 rounded-xl bg-surface-variant/30 hover:bg-surface-variant/60 text-on-surface-variant hover:text-on-surface flex items-center justify-center mb-3 transition-all duration-200 group/cmd relative cursor-pointer border border-outline-variant/10">
        <span class="material-symbols-outlined text-lg group-hover/cmd:scale-110 transition-transform">search</span>
      </button>

      <div class="w-8 h-px bg-outline-variant/15 mb-3"></div>

      <!-- BAC Navigation Icons (RBAC Filtered) : axe X verrouillé (jamais de
           scroll horizontal), scroll Y masqué mais actif. Les tooltips sont
           rendus par le conteneur flottant #rail-tooltip (fixed) piloté par
           [data-rail-tip] — aucun élément absolu ne déborde du rail. -->
      <nav id="mosaix-slot-shell-sidebar-primary" data-mosaix-slot="shell.sidebar.primary" aria-label="Navigation principale" class="flex flex-col gap-3 w-full items-center overflow-y-auto overflow-x-hidden no-scrollbar py-1 transition-all">
        <!-- Home Navigation Item -->
        <a data-rail-tip="Accueil Fil Social" data-rail-sub="Flux Général MosaiX" aria-label="Accueil Fil Social — Flux Général MosaiX" ${activeRoute === "/" ? 'aria-current="page"' : ""} class="w-11 h-11 flex items-center justify-center transition-all duration-300 group relative ${activeRoute === "/" ? "text-primary font-bold" : "text-on-surface-variant/80 hover:text-on-surface"}" href="/">
          <span class="material-symbols-outlined text-2xl group-hover:scale-110 transition-transform">home</span>

          <!-- Active Pill Indicator -->
          <div class="absolute left-0 w-1 bg-primary-solid rounded-r-full transition-all duration-300 origin-left
                      ${activeRoute === "/" ? "h-7 scale-y-100 shadow-sm shadow-primary/50" : "h-2 scale-y-0 group-hover:h-4 group-hover:scale-y-100"}"></div>
        </a>

        <div class="w-8 h-px bg-outline-variant/15 my-0.5"></div>

        <!-- Authorized BAC List -->
        ${allowedApps
          .map((app) => {
            const isActive = isNavItemActive(app.route, activeRoute);
            return `
            <a data-rail-tip="${escapeHtml(app.name)}" data-rail-sub="${escapeHtml(app.category)}" aria-label="${escapeHtml(app.name)} — ${escapeHtml(app.category)}" ${isActive ? 'aria-current="page"' : ""} class="w-11 h-11 flex items-center justify-center transition-all duration-300 group relative ${isActive ? "text-primary font-bold" : "text-on-surface-variant/80 hover:text-on-surface"}" href="${app.route}">
              <span class="text-2xl group-hover:scale-110 transition-transform">${renderBacIcon(app.icon)}</span>

              <!-- Active Pill Indicator -->
              <div class="absolute left-0 w-1 bg-primary-solid rounded-r-full transition-all duration-300 origin-left
                          ${isActive ? "h-7 scale-y-100 shadow-sm shadow-primary/50" : "h-2 scale-y-0 group-hover:h-4 group-hover:scale-y-100"}"></div>
            </a>
          `;
          })
          .join("")}
      </nav>

      <!-- Bottom User Profile Avatar & Mobile Drawer Toggle -->
      <div class="mt-auto flex flex-col gap-3 w-full items-center pt-3 border-t border-outline-variant/15">
        <button onclick="toggleMobileDrawer()" data-rail-tip="Menu Mobile" aria-label="Menu mobile" class="lg:hidden w-10 h-10 rounded-xl bg-surface-variant/40 text-on-surface flex items-center justify-center relative group/mob cursor-pointer hover:bg-surface-variant/70 transition-colors" title="Menu Mobile">
          <span class="material-symbols-outlined text-lg">menu</span>
        </button>

        <!-- Synchronized Bottom Profile Avatar (guests go to login, members to their Citadelle account) -->
        <a href="${isGuestProfile(user) ? `/login?next=${encodeURIComponent(activeRoute)}` : "/citadelle?tab=account"}" data-rail-tip="${escapeHtml(displayLabel)}" data-rail-sub="${escapeHtml(displayRole)}" aria-label="${escapeHtml(displayLabel)} — ${escapeHtml(displayRole)}" class="w-11 h-11 ${activeSpace ? "rounded-2xl" : "rounded-full"} border-2 ${activeSpace ? "border-emerald-500/60 hover:border-emerald-400 shadow-lg shadow-emerald-500/20" : "border-outline-variant/30 hover:border-primary shadow-lg shadow-primary/10"} transition-all duration-300 cursor-pointer flex items-center justify-center ${activeSpace ? "bg-emerald-600/20 text-emerald-400" : "bg-primary/25 text-primary"} font-bold text-base relative group/avatar">
          <span>${displayAvatar}</span>
          <span class="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full ${activeSpace ? "bg-emerald-400" : "bg-emerald-500"} border-2 border-surface flex items-center justify-center text-[7px] font-bold text-surface-container-lowest">✓</span>
        </a>
      </div>

      <!-- Floating rail tooltip (single fixed container: aucun débordement in-flow) -->
      <div id="rail-tooltip" role="tooltip" aria-hidden="true" class="rail-tip"></div>
    </div>
  `;
}

function isRouteActive(actionRoute: string, currentUrl: string): boolean {
  // Délégation au helper unique (D04) : plus aucun algo local dans le renderer.
  return isNavItemActive(actionRoute, currentUrl);
}

export interface CtaConfig {
  label: string;
  icon: string;
  action: string;
}

export type CtaConfigFactory = (customLabel?: string) => CtaConfig;

// Registre typé : extension = nouvelle entrée, aucune modification de getCtaConfig.
const ctaConfigFactories: Record<string, CtaConfigFactory> = {
  shell_home: (customLabel) => ({
    label: customLabel || "Nouveau Pulse",
    icon: "edit_square",
    action:
      "const c = document.getElementById('composer-text'); if(c){ c.focus(); window.scrollTo({top: 0, behavior: 'smooth'}); }",
  }),
  imperia: (customLabel) => ({
    label: customLabel || "Créer une politique",
    icon: "how_to_vote",
    action: "window.location.href='/imperia?tab=policies';",
  }),
  commerce: (customLabel) => ({
    label: customLabel || "Voir Panier",
    icon: "shopping_cart",
    action: "window.location.href='/commerce?view=cart';",
  }),
  spaces: (customLabel) => ({
    label: customLabel || "Nouveau Space",
    icon: "create_new_folder",
    action: "window.location.href='/spaces?view=new';",
  }),
  solidarity: (customLabel) => ({
    label: customLabel || "Participer à l'Aide",
    icon: "handshake",
    action: "window.location.href='/solidarity?view=help';",
  }),
  beam: (customLabel) => ({
    label: customLabel || "Nouveau Salon",
    icon: "add_comment",
    action: "window.location.href='/beam?view=channels';",
  }),
  portfolio: (customLabel) => ({
    label: customLabel || "Gérer le catalogue",
    icon: "upload_file",
    action: "window.location.href='/portfolio?view=all';",
  }),
  booking: (customLabel) => ({
    label: customLabel || "Prendre RDV",
    icon: "calendar_month",
    action: "window.location.href='/booking';",
  }),
  identity: (customLabel) => ({
    label: customLabel || "Gérer mon compte",
    icon: "manage_accounts",
    action: "window.location.href='/citadelle?tab=account';",
  }),
};

export function registerCtaConfig(bacId: string, factory: CtaConfigFactory): void {
  ctaConfigFactories[bacId] = factory;
}

export function getCtaConfig(bacId: string, customLabel?: string): CtaConfig {
  const factory = ctaConfigFactories[bacId];
  if (factory) return factory(customLabel);
  return {
    label: customLabel || "Action Rapide",
    icon: "bolt",
    action:
      "const c = document.getElementById('composer-text'); if(c){ c.focus(); }",
  };
}

// -----------------------------------------------------------------------------
// SECONDARY SIDEBAR RENDERER (CONTEXTUAL ACTIONS FILTERED BY PERMISSION)
// -----------------------------------------------------------------------------
// -----------------------------------------------------------------------------
// SECONDARY SIDEBAR RENDERER (FROM VIEWMODEL — DÉCLARATIF, AUCUN BAC EN DUR)
// -----------------------------------------------------------------------------
/**
 * Rendu de la barre latérale secondaire à partir d'un ShellSecondaryNavViewModel
 * (projection déclarative fournie par le composition root).
 * Aucune branche BAC spécifique n'est codée en dur : les actions, titres et
 * libellés viennent entièrement de la configuration du projet.
 */
/**
 * Switcher d'espace (acting-as) en tête de sidebar : présent uniquement
 * quand le ViewModel porte des espaces (surface dashboard Spaces). Le
 * changement délègue à `switchActiveSpace` (cookie de sélection + reload),
 * exactement comme le sélecteur du tiroir utilisateur.
 */
function renderSpaceSwitcher(
  spaces: ShellSecondaryNavViewModel["spaces"],
): string {
  if (!spaces || spaces.length === 0) return "";
  const hasActive = spaces.some((space) => space.active);
  return `
        <div class="px-0.5 pb-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant px-2">Espace actif</span>
          <select onchange="switchActiveSpace(this.value)" aria-label="Changer d'espace actif" class="mt-1 w-full bg-surface-container/60 hover:bg-surface-container focus:bg-surface-container border border-outline-variant/20 rounded-xl px-3 py-2 text-xs font-semibold text-on-surface cursor-pointer transition focus:outline-none">
            <option value="none"${hasActive ? "" : " selected"}>Compte personnel</option>
            ${spaces
              .map(
                (space) =>
                  `<option value="${escapeHtml(space.id)}"${space.active ? " selected" : ""}>${escapeHtml(space.name)}</option>`,
              )
              .join("")}
          </select>
        </div>`;
}

export function renderSecondaryNavFromViewModel(
  secondaryNav: ShellSecondaryNavViewModel,
  // `activeSpace` reste accepté pour compatibilité d'appel : l'indicateur
  // d'espace décoratif (« Réseau Principal · Connecté ») a été supprimé.
  _activeSpace: SpaceProfile | string | null,
  currentUrl: string,
): string {
  const renderActionLink = (action: ShellActionViewModel): string => {
    // Le ViewModel peut déjà porter la décision d'état actif (un seul item,
    // calculé par le moteur) ; sinon on la dérive de la route.
    const isActive = action.active ?? isNavItemActive(action.route, currentUrl);
    return `
              <a ${isActive ? 'aria-current="page"' : ""} class="sidebar-nav-item flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-all duration-200 group text-xs font-medium ${isActive ? "bg-primary/15 text-primary font-semibold border border-primary/25 shadow-sm" : "text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/30 hover:translate-x-0.5 border border-transparent"}" href="${action.route || "#"}" data-search="${escapeHtml(action.label.toLowerCase())}">
                <div class="flex items-center gap-2 truncate">
                  ${isActive ? `<span class="w-1 h-3.5 rounded-full bg-primary-solid shrink-0"></span>` : ""}
                  <span class="material-symbols-outlined text-base ${isActive ? "text-primary" : "text-primary/80"} group-hover:scale-110 transition-transform">${escapeHtml(action.icon || "bolt")}</span>
                  <span class="truncate">${escapeHtml(action.label)}</span>
                </div>
                ${action.badge ? `<span class="px-1.5 py-0.2 text-[9px] font-bold rounded ${action.badgeClass || "bg-primary/20 text-primary"}">${escapeHtml(action.badge)}</span>` : ""}
              </a>
            `;
  };

  const groups = secondaryNav.groups ?? [];
  // Les actions sans groupe doivent rester visibles : quand des groupes
  // existent, elles sont rendues en liens plats après les groupes (le CTA
  // inférieur, qui reprend la première action navigate, n'est pas doublé).
  // Ordre voulu dans la sidebar : les groupes d'abord (sections contextuelles
  // de la page — filtres, modes), les raccourcis génériques plats ensuite.
  const groupedIds = new Set(groups.flatMap((group) => group.actions.map((a) => a.id)));
  const ungroupedActions = secondaryNav.actions.filter(
    (action) =>
      !groupedIds.has(action.id) &&
      !(groups.length > 0 && secondaryNav.cta && action.id === secondaryNav.cta.id),
  );
  // Chaque groupe est une section pliable native (`<details>`), donc utilisable
  // sans JavaScript. L'état est mémorisé client-side ; la section de la page
  // courante est toujours dépliée au rendu.
  const actionsHtml =
    (groups.length > 0
      ? groups
          .map(
            (group, index) => `
            <details class="group sidebar-nav-group ${index === 0 ? "pt-0.5" : "pt-1.5 mt-0.5 border-t border-outline-variant/10"}" data-nav-group="${escapeHtml(group.id)}" open>
              <summary class="flex items-center justify-between gap-2 px-2 py-1 rounded-md cursor-pointer select-none list-none text-on-surface-variant/80 hover:text-on-surface hover:bg-surface-variant/25 transition-colors">
                <span class="flex items-start gap-1 min-w-0">
                  <span class="material-symbols-outlined text-[14px] text-on-surface-variant/50 transition-transform duration-200 group-open:rotate-90">chevron_right</span>
                  <span class="text-[10px] font-bold uppercase tracking-wider leading-tight">${escapeHtml(group.label)}</span>
                </span>
                <span class="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-surface-variant/40 text-on-surface-variant/80">${group.actions.length}</span>
              </summary>
              <div class="flex flex-col gap-0.5 pt-0.5">
                ${group.actions.map(renderActionLink).join("")}
              </div>
            </details>
          `,
          )
          .join("")
      : "") +
    ungroupedActions.map(renderActionLink).join("");

  return `
    <nav id="mosaix-secondary-sidebar" class="secondary-sidebar hidden lg:flex flex-col w-64 shrink-0 bg-surface-container-low/80 fixed left-[72px] top-0 h-full border-r border-outline-variant/20 backdrop-blur-2xl py-5 px-3.5 gap-4 z-40 transition-all duration-300 select-none shadow-2xl">
      <!-- Context Header -->
      <div class="flex items-center justify-between pb-3.5 border-b border-outline-variant/15">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-surface-container-high/90 border border-outline-variant/30 flex items-center justify-center text-lg shrink-0 shadow-inner">
            <span class="material-symbols-outlined text-lg">business</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <h1 class="font-bold text-sm text-on-surface tracking-tight truncate">${escapeHtml(secondaryNav.contextTitle)}</h1>
              ${secondaryNav.contextSubtitle ? `<p class="text-[11px] text-primary/90 font-medium truncate mt-0.5">${escapeHtml(secondaryNav.contextSubtitle)}</p>` : ""}
            </div>
          </div>
        </div>

        <!-- Collapse Trigger Inside Header -->
        <button onclick="toggleSecondarySidebar()" title="Replier la barre latérale" class="p-1.5 rounded-lg text-on-surface-variant/70 hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer shrink-0" aria-label="Replier la barre latérale">
          <span class="material-symbols-outlined text-base">chevron_left</span>
        </button>
      </div>

      <!-- Quick Instant Filter -->
      <div class="relative px-0.5">
        <input
          type="text"
          id="secondary-sidebar-filter"
          placeholder="Rechercher une section..."
          oninput="filterSecondarySidebar(this.value)"
          class="w-full bg-surface-container/60 hover:bg-surface-container focus:bg-surface-container border border-outline-variant/20 focus:border-primary/40 rounded-xl px-3 py-1.5 pl-8 text-xs text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none transition shadow-inner"
        >
        <span class="material-symbols-outlined text-xs text-on-surface-variant/50 absolute left-3 top-2.5 pointer-events-none">search</span>
        <button
          id="secondary-sidebar-filter-clear"
          onclick="clearSecondarySidebarFilter()"
          class="hidden absolute right-2.5 top-2 text-on-surface-variant/60 hover:text-on-surface text-xs font-bold w-4 h-4 rounded-full items-center justify-center cursor-pointer"
        >&times;</button>
      </div>

      ${renderSpaceSwitcher(secondaryNav.spaces)}
      <!-- Contextual Action Items (déclaratifs, provenant de la configuration du projet) -->
      <div id="mosaix-slot-shell-sidebar-secondary" data-mosaix-slot="shell.sidebar.secondary" class="flex flex-col gap-0.5 flex-grow overflow-y-auto pr-1 secondary-sidebar-scroll transition-all">
        <div class="flex items-center justify-between px-2 pt-0.5 mb-0.5">
          <span class="text-[10px] font-bold text-on-surface-variant/70 uppercase tracking-wider">Navigation & Outils</span>
          <span class="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-surface-variant/40 text-on-surface-variant/80">${secondaryNav.actions.length}</span>
        </div>

        ${secondaryNav.actions.length > 0
          ? actionsHtml
          : `<p class="text-xs text-on-surface-variant/60 p-2 italic">Aucune action disponible pour votre niveau d'accès.</p>`}
      </div>

      <!-- Context CTA -->
      ${secondaryNav.cta ? `
      <div class="mt-auto pt-3 border-t border-outline-variant/15 flex flex-col gap-2">
        <button onclick="${secondaryNav.cta.route ? `window.location.href='${escapeHtml(secondaryNav.cta.route)}'` : `void(0)`}" class="w-full bg-primary-solid hover:bg-primary/90 text-on-primary font-bold py-2.5 px-4 rounded-xl transition-all duration-200 shadow-md shadow-primary/25 hover:shadow-lg hover:shadow-primary/35 active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer text-xs border border-primary/30">
          <span class="material-symbols-outlined text-sm">${escapeHtml(secondaryNav.cta.icon || "bolt")}</span>
          <span>${escapeHtml(secondaryNav.cta.label)}</span>
        </button>
      </div>
      ` : ""}
    </nav>
  `;
}

export function renderSecondarySidebar(
  user: UserProfile,
  activeBacId: string,
  currentUrl: string = "/",
  activeSpace?: SpaceProfile | string | null,
  secondaryNav?: ShellSecondaryNavViewModel,
): string {
  const cleanBacId = (activeBacId || "").replace(/^@(?:apps|ijideals)\//, "");
  const isImperia = cleanBacId === "imperia";

  // Si un ViewModel de navigation secondaire est fourni, l'utiliser (actions
  // déclaratives fournies par la configuration du projet). Aucune branche
  // BAC spécifique n'est codée en dur dans le Shell.
  if (secondaryNav) {
    return renderSecondaryNavFromViewModel(secondaryNav, activeSpace ?? null, currentUrl);
  }

  if (isImperia) {
    return `
      <nav id="mosaix-secondary-sidebar" class="secondary-sidebar hidden lg:flex flex-col w-64 shrink-0 bg-surface-container-low/80 fixed left-[72px] top-0 h-full border-r border-outline-variant/20 backdrop-blur-2xl py-5 px-3.5 gap-4 z-40 transition-all duration-300 select-none shadow-2xl">
        <!-- Context Header -->
        <div class="flex items-center justify-between pb-3.5 border-b border-outline-variant/15">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-surface-container-high/90 border border-outline-variant/30 flex items-center justify-center text-lg shrink-0 shadow-inner">
              🏛️
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <h1 class="font-bold text-sm text-on-surface tracking-tight truncate">Gouvernance</h1>
                <span class="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1"></span>
                  En direct
                </span>
              </div>
              <p class="text-[11px] text-primary/90 font-medium truncate mt-0.5">Décisions & Consultations</p>
            </div>
          </div>

          <!-- Collapse Trigger Inside Header -->
          <button onclick="toggleSecondarySidebar()" title="Replier la barre latérale" class="p-1.5 rounded-lg text-on-surface-variant/70 hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer shrink-0" aria-label="Replier la barre latérale">
            <span class="material-symbols-outlined text-base">chevron_left</span>
          </button>
        </div>

        <!-- Quick Instant Filter -->
        <div class="relative px-0.5">
          <input
            type="text"
            id="secondary-sidebar-filter"
            placeholder="Rechercher une section..."
            oninput="filterSecondarySidebar(this.value)"
            class="w-full bg-surface-container/60 hover:bg-surface-container focus:bg-surface-container border border-outline-variant/20 focus:border-primary/40 rounded-xl px-3 py-1.5 pl-8 text-xs text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none transition shadow-inner"
          >
          <span class="material-symbols-outlined text-xs text-on-surface-variant/50 absolute left-3 top-2.5 pointer-events-none">search</span>
          <button
            id="secondary-sidebar-filter-clear"
            onclick="clearSecondarySidebarFilter()"
            class="hidden absolute right-2.5 top-2 text-on-surface-variant/60 hover:text-on-surface text-xs font-bold w-4 h-4 rounded-full items-center justify-center cursor-pointer"
          >&times;</button>
        </div>

        <!-- Scrollable Menu of Integrated BAC Admin Pages -->
        <div id="mosaix-slot-shell-sidebar-secondary" data-mosaix-slot="shell.sidebar.secondary" class="flex flex-col gap-1 flex-grow overflow-y-auto pr-1 secondary-sidebar-scroll transition-all">
          ${IMPERIA_NAV_SECTIONS.map(
            (section, sIdx) => `
            <div class="flex items-center justify-between px-2 pb-1 mb-1 ${sIdx === 0 ? "pt-1" : "pt-4 border-t border-outline-variant/10"}">
              <span class="text-[10px] font-bold text-on-surface-variant/70 uppercase tracking-wider">${escapeHtml(section.title)}</span>
              <span class="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-surface-variant/40 text-on-surface-variant/80">${section.items.length}</span>
            </div>

            ${section.items
              .map(
                (item) => `
              <button onclick="switchAdminTab('${escapeHtml(item.id)}')" id="sidebar-tab-${item.id}" data-search="${escapeHtml(item.searchKeywords)}" class="admin-tab-btn sidebar-nav-item flex items-center justify-between px-3 py-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/30 hover:translate-x-0.5 transition-all duration-200 group text-xs font-medium w-full text-left cursor-pointer border border-transparent">
                <div class="flex items-center gap-2.5 truncate">
                  <span class="material-symbols-outlined text-base text-primary/80 group-hover:scale-110 transition-transform">${escapeHtml(item.icon)}</span>
                  <span class="truncate">${escapeHtml(item.label)}</span>
                </div>
                ${
                  item.badgeText
                    ? `
                  <span class="px-1.5 py-0.2 text-[9px] font-bold rounded ${item.badgeClass || "bg-primary/20 text-primary"} ${item.isLive ? "flex items-center gap-1" : ""}">
                    ${item.isLive ? '<span class="w-1 h-1 rounded-full bg-emerald-400 animate-ping"></span>' : ""}
                    ${escapeHtml(item.badgeText)}
                  </span>
                `
                    : ""
                }
              </button>
            `,
              )
              .join("")}
          `,
          ).join("")}

          <div id="secondary-sidebar-empty-state" class="hidden text-center py-6 text-xs text-on-surface-variant/60 italic">
            Aucun outil trouvé.
          </div>
        </div>

        <!-- Quick Switch Back to Home & Status Footer -->
        <div class="mt-auto pt-3 border-t border-outline-variant/15 flex flex-col gap-2">
          <a href="/" class="w-full bg-surface-container/60 hover:bg-surface-container text-on-surface border border-outline-variant/20 font-semibold py-2 px-3 rounded-xl transition duration-200 flex items-center justify-center gap-2 text-xs group shadow-sm">
            <span class="material-symbols-outlined text-sm text-primary group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
            <span>Retour Accueil</span>
          </a>

          <div class="flex items-center justify-between px-1 text-[10px] text-on-surface-variant/60">
            <span class="flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              Réseau Actif
            </span>
            <span class="font-medium text-[10px] text-emerald-400">Opérationnel</span>
          </div>
        </div>
      </nav>
    `;
  }

  const contextContribution =
    shellRegistry.getForBac(activeBacId) ||
    shellRegistry.getForBac(cleanBacId) ||
    shellRegistry.getForBac(`@ijideals/${cleanBacId}`) ||
    shellRegistry.getForBac("shell_home");

  if (!contextContribution) {
    // No declarative context for this BAC (new BAC not yet projected in the
    // project configuration): render no secondary sidebar at all. A broken
    // placeholder ("Contexte introuvable.") is never shown to end users.
    return "";
  }

  const { context, actions } = contextContribution;
  const contextIcon =
    shellRegistry.getIconForBac(cleanBacId, "") ||
    shellRegistry.getIconForBac(activeBacId, "") ||
    (cleanBacId === "shell_home" ? "🌐" : "⚡");
  const cta = getCtaConfig(cleanBacId, context.ctaLabel);

  // Filter actions based on specific user permission requirements
  const userPerms = getUserPermissions(user);
  const permittedActions = actions.filter((action) => {
    if (!action.permission) return true;
    return userPerms.includes(action.permission);
  });

  return `
    <nav id="mosaix-secondary-sidebar" class="secondary-sidebar hidden lg:flex flex-col w-64 shrink-0 bg-surface-container-low/80 fixed left-[72px] top-0 h-full border-r border-outline-variant/20 backdrop-blur-2xl py-5 px-3.5 gap-4 z-40 transition-all duration-300 select-none shadow-2xl">
      <!-- Context Header -->
      <div class="flex items-center justify-between pb-3.5 border-b border-outline-variant/15">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-surface-container-high/90 border border-outline-variant/30 flex items-center justify-center text-lg shrink-0 shadow-inner">
            ${contextIcon}
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <h1 class="font-bold text-sm text-on-surface tracking-tight truncate">${escapeHtml(context.title)}</h1>
              <span class="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1"></span>
                Actif
              </span>
            </div>
            <p class="text-[11px] text-primary/90 font-medium truncate mt-0.5">${escapeHtml(context.subtitle)}</p>
          </div>
        </div>

        <!-- Collapse Trigger Inside Header -->
        <button onclick="toggleSecondarySidebar()" title="Replier la barre latérale" class="p-1.5 rounded-lg text-on-surface-variant/70 hover:text-on-surface hover:bg-surface-variant/40 transition cursor-pointer shrink-0" aria-label="Replier la barre latérale">
          <span class="material-symbols-outlined text-base">chevron_left</span>
        </button>
      </div>

      <!-- Quick Instant Filter -->
      <div class="relative px-0.5">
        <input
          type="text"
          id="secondary-sidebar-filter"
          placeholder="Rechercher une option..."
          oninput="filterSecondarySidebar(this.value)"
          class="w-full bg-surface-container/60 hover:bg-surface-container focus:bg-surface-container border border-outline-variant/20 focus:border-primary/40 rounded-xl px-3 py-1.5 pl-8 text-xs text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none transition shadow-inner"
        >
        <span class="material-symbols-outlined text-xs text-on-surface-variant/50 absolute left-3 top-2.5 pointer-events-none">search</span>
        <button
          id="secondary-sidebar-filter-clear"
          onclick="clearSecondarySidebarFilter()"
          class="hidden absolute right-2.5 top-2 text-on-surface-variant/60 hover:text-on-surface text-xs font-bold w-4 h-4 rounded-full flex items-center justify-center cursor-pointer"
        >&times;</button>
      </div>

      <!-- Contextual Action Items (Filtered by User Permissions) -->
      <div id="mosaix-slot-shell-sidebar-secondary" data-mosaix-slot="shell.sidebar.secondary" class="flex flex-col gap-1 flex-grow overflow-y-auto pr-1 secondary-sidebar-scroll transition-all">
        <div class="flex items-center justify-between px-2 pt-1 mb-1">
          <span class="text-[10px] font-bold text-on-surface-variant/70 uppercase tracking-wider">Navigation & Outils</span>
          <span class="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-surface-variant/40 text-on-surface-variant/80">${permittedActions.length}</span>
        </div>

        ${
          permittedActions.length > 0
            ? permittedActions
                .map((action) => {
                  const isActive = isRouteActive(action.route, currentUrl);
                  return `
            <a ${isActive ? 'aria-current="page"' : ""} class="sidebar-nav-item flex items-center justify-between px-3 py-2 rounded-xl transition-all duration-200 group text-xs font-medium ${isActive ? "bg-primary/15 text-primary font-semibold border border-primary/25 shadow-sm" : "text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/30 hover:translate-x-0.5 border border-transparent"}" href="${action.route}" data-search="${escapeHtml(action.label.toLowerCase())}">
              <div class="flex items-center gap-2.5 truncate">
                ${isActive ? `<span class="w-1 h-3.5 rounded-full bg-primary-solid shrink-0"></span>` : ""}
                <span class="material-symbols-outlined text-base ${isActive ? "text-primary" : "text-primary/80"} group-hover:scale-110 transition-transform">${action.icon}</span>
                <span class="truncate">${escapeHtml(action.label)}</span>
              </div>
              ${action.badge ? `<span class="px-1.5 py-0.2 text-[9px] font-bold rounded ${action.badgeClass || "bg-primary/20 text-primary"}">${escapeHtml(action.badge)}</span>` : ""}
            </a>
          `;
                })
                .join("")
            : `
          <p class="text-xs text-on-surface-variant/60 p-2 italic">Aucune action disponible pour votre niveau d'accès.</p>
        `
        }

        <div id="secondary-sidebar-empty-state" class="hidden text-center py-6 text-xs text-on-surface-variant/60 italic">
          Aucun résultat pour cette recherche.
        </div>
      </div>

      <!-- Context Call to Action & Space Indicator -->
      <div class="mt-auto pt-3 border-t border-outline-variant/15 flex flex-col gap-2">
        ${isGuestProfile(user) ? `
        <a href="/login?next=${encodeURIComponent(currentUrl)}" class="w-full bg-primary-solid hover:bg-primary/90 text-on-primary font-bold py-2.5 px-4 rounded-xl transition-all duration-200 shadow-md shadow-primary/25 flex items-center justify-center gap-2 cursor-pointer text-xs border border-primary/30">
          <span class="material-symbols-outlined text-sm">login</span>
          <span>Se connecter</span>
        </a>` : `
        <button onclick="${cta.action}" class="w-full bg-primary-solid hover:bg-primary/90 text-on-primary font-bold py-2.5 px-4 rounded-xl transition-all duration-200 shadow-md shadow-primary/25 hover:shadow-lg hover:shadow-primary/35 active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer text-xs border border-primary/30">
          <span class="material-symbols-outlined text-sm">${cta.icon}</span>
          <span>${escapeHtml(cta.label)}</span>
        </button>`}

      </div>
    </nav>
  `;
}

// -----------------------------------------------------------------------------
// APPS LAUNCHER (menu « applications » de l'en-tête, inspiré du lanceur Google)
// -----------------------------------------------------------------------------
/**
 * Grille des BAC visibles, alimentée par le même ViewModel que le rail
 * primaire (aucune autorisation recalculée dans le renderer). Le bouton et le
 * panneau sont rendus ensemble ; `toggleAppsLauncher()` vit dans
 * `shell-client-scripts.ts`.
 */
export function renderAppsLauncher(
  primaryNav?: ShellPrimaryNavViewModel,
  user?: UserProfile,
): string {
  const items = (primaryNav?.items ?? []).filter(
    (item) => item.visible && item.route,
  );
  if (items.length === 0) return "";

  // Les items de navigation portent soit un nom de Material Symbol nu
  // ("apps"), soit la mini-syntaxe de `renderBacIcon` (emoji, `material:`,
  // `asset:`, URL d'image). On ne rend jamais un nom nu comme du texte.
  // L'icône du manifeste BAC (même source que le rail) prime sur le repli.
  const discoveryIcon = (id: string): string | undefined => {
    const cleanId = id.replace(/^@(?:apps|ijideals)\//, "");
    const app = apps.find(
      (entry) =>
        entry.id === id ||
        entry.id.replace(/^@(?:apps|ijideals)\//, "") === cleanId,
    );
    return app?.icon;
  };

  const renderNavIcon = (item: ShellNavItemViewModel): string => {
    const value = (discoveryIcon(item.id) ?? item.icon ?? "").trim();
    if (!value) {
      return `<span class="material-symbols-outlined" aria-hidden="true">apps</span>`;
    }
    if (/^[a-z0-9_]+$/i.test(value)) {
      return `<span class="material-symbols-outlined" aria-hidden="true">${escapeHtml(value)}</span>`;
    }
    return renderBacIcon(value);
  };

  const tiles = items
    .map(
      (item: ShellNavItemViewModel) => `
      <a href="${escapeHtml(item.route)}" role="menuitem" title="${escapeHtml(item.label)}" ${item.active ? 'aria-current="page"' : ""} class="flex flex-col items-center gap-1.5 rounded-xl p-2 text-center transition hover:bg-surface-variant/40 ${item.active ? "bg-primary/10" : ""}">
        <span class="flex h-10 w-10 items-center justify-center rounded-full text-xl ${item.active ? "bg-primary/20 text-primary" : "bg-surface-container-high text-primary"}">${renderNavIcon(item)}</span>
        <span class="w-full truncate text-[10px] font-medium ${item.active ? "text-primary" : "text-on-surface"}">${escapeHtml(item.label)}</span>
      </a>`,
    )
    .join("");

  return `
    <div class="relative md:hidden" id="apps-launcher">
      <button type="button" onclick="toggleAppsLauncher(event)" aria-haspopup="true" aria-expanded="false" aria-controls="apps-launcher-panel" aria-label="Applications MosaiX" title="Applications MosaiX" class="flex h-9 w-9 items-center justify-center rounded-xl text-on-surface-variant transition hover:bg-surface-variant/40 hover:text-on-surface cursor-pointer">
        <span class="material-symbols-outlined text-lg" aria-hidden="true">apps</span>
      </button>
      <div id="apps-launcher-panel" role="menu" aria-label="Applications MosaiX" class="absolute right-0 top-full z-[90] mt-2 hidden w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 rounded-2xl border border-outline-variant/30 bg-surface-container-high p-3 shadow-2xl">
        <div class="flex items-center justify-between px-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/70">Applications</span>
          <span class="text-[10px] font-bold text-on-surface-variant/60">${items.length}</span>
        </div>
        <div class="grid grid-cols-3 gap-1">${tiles}</div>
        <a href="/search" role="menuitem" class="mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-outline-variant/30 px-3 py-2 text-[11px] font-semibold text-on-surface-variant transition hover:bg-surface-variant/40 hover:text-on-surface">
          <span class="material-symbols-outlined text-sm" aria-hidden="true">search</span>
          Rechercher une application
        </a>
        ${user && !isGuestProfile(user) ? `<a href="/agenda" role="menuitem" class="flex items-center justify-center gap-1.5 rounded-xl border border-outline-variant/30 px-3 py-2 text-[11px] font-semibold text-on-surface-variant transition hover:bg-surface-variant/40 hover:text-on-surface">
          <span class="material-symbols-outlined text-sm" aria-hidden="true">event</span>
          Mon agenda
        </a>` : ""}
      </div>
    </div>`;
}

// -----------------------------------------------------------------------------
// MOBILE SECONDARY NAV (rail contextuel accessible sur téléphone)
// -----------------------------------------------------------------------------
/**
 * Le rail secondaire est `hidden lg:flex` : sur mobile, le bouton « menu » de
 * l'en-tête ouvre ce panneau au lieu du tiroir de navigation principale. Les
 * actions proviennent du même ViewModel, donc la même autorisation serveur.
 */
export function renderMobileSecondaryNav(
  secondaryNav?: ShellSecondaryNavViewModel,
): string {
  if (!secondaryNav) return "";
  const actions = secondaryNav.actions ?? [];
  if (actions.length === 0) return "";

  const renderAction = (action: ShellActionViewModel): string => {
    const isActive = action.active ?? false;
    return `
      <a href="${escapeHtml(action.route || "#")}" ${isActive ? 'aria-current="page"' : ""} class="sidebar-nav-item flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? "bg-primary/15 text-primary" : "text-on-surface-variant hover:bg-surface-variant/40 hover:text-on-surface"}">
        <span class="material-symbols-outlined text-base ${isActive ? "text-primary" : "text-primary/80"}" aria-hidden="true">${escapeHtml(action.icon || "bolt")}</span>
        <span class="truncate">${escapeHtml(action.label)}</span>
        ${action.badge ? `<span class="ml-auto rounded-full ${action.badgeClass || "bg-primary/20 text-primary"} px-1.5 py-0.5 text-[9px] font-bold">${escapeHtml(action.badge)}</span>` : ""}
      </a>`;
  };

  const groups = secondaryNav.groups ?? [];
  const body =
    groups.length > 0
      ? groups
          .map(
            (group) => `
        <div class="flex flex-col gap-1">
          <span class="px-2 pt-2 text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/70">${escapeHtml(group.label)}</span>
          ${group.actions.map(renderAction).join("")}
        </div>`,
          )
          .join("")
      : `<div class="flex flex-col gap-1">${actions.map(renderAction).join("")}</div>`;

  return `
    <div id="secondary-nav-mobile" class="fixed inset-0 z-[130] hidden items-stretch justify-end bg-black/45 backdrop-blur-sm" inert aria-hidden="true" onclick="if (event.target === this) toggleSecondaryNavMobile(false)">
      <aside role="dialog" aria-modal="true" aria-labelledby="secondary-nav-mobile-title" class="flex h-full w-full max-w-sm flex-col gap-4 overflow-y-auto border-l border-outline-variant/30 bg-surface-container-low p-4 shadow-2xl">
        <header class="flex items-start justify-between gap-3 border-b border-outline-variant/20 pb-3">
          <div class="min-w-0">
            <h2 id="secondary-nav-mobile-title" class="truncate text-sm font-bold text-on-surface">${escapeHtml(secondaryNav.contextTitle)}</h2>
            ${secondaryNav.contextSubtitle ? `<p class="truncate text-[11px] text-primary/90">${escapeHtml(secondaryNav.contextSubtitle)}</p>` : ""}
          </div>
          <button type="button" onclick="toggleSecondaryNavMobile(false)" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-on-surface-variant transition hover:bg-surface-variant/40 hover:text-on-surface cursor-pointer" aria-label="Fermer la navigation contextuelle">
            <span class="material-symbols-outlined text-xl" aria-hidden="true">close</span>
          </button>
        </header>
        ${renderSpaceSwitcher(secondaryNav.spaces)}
        <nav aria-label="Navigation contextuelle" class="flex flex-col gap-1">${body}</nav>
      </aside>
    </div>`;
}
// -----------------------------------------------------------------------------
// ANONYMOUS AUTH BUTTONS (AUTH-07 — rendered instead of the user menu when
// the request carries no valid session; never a persona, never a menu)
// -----------------------------------------------------------------------------
export function renderAuthButtons(requestPath = "/"): string {
  const next = encodeURIComponent(requestPath || "/");
  return `
    <div class="flex items-center gap-2 shrink-0" id="auth-buttons">
      <a
        href="/login?next=${next}"
        class="px-3 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/40 border border-transparent hover:border-outline-variant/20 transition"
      >Se connecter</a>
      <a
        href="/register?next=${next}"
        class="px-3 py-1.5 rounded-xl text-xs font-bold bg-primary-solid text-on-primary hover:bg-primary/90 shadow-sm shadow-primary/25 transition"
      >Créer un compte</a>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// USER SWITCHER & CONTEXT DROPDOWN HEADER COMPONENT (PRE-PRODUCTION GRADE)
// AUTHENTICATED ONLY: callers must branch on `SsrAuthContext` and render
// `renderAuthButtons()` for anonymous requests. Passing a fallback local
// profile as proof of authentication is forbidden.
// -----------------------------------------------------------------------------
/**
 * URL du profil public du Space agi (acting-as) : les liens « profil »
 * pointent vers le Space courant plutôt que vers le compte utilisateur.
 * Le slug public (`handle`) prime ; repli sur l'id interne (le BAC Spaces
 * résout les deux).
 */
function spaceProfileHref(
  space: SpaceProfile | string | null | undefined,
): string | null {
  const profile =
    typeof space === "string"
      ? (SPACES_LIST.find((s) => s.id === space) ?? null)
      : (space ?? null);
  if (!profile?.id) return null;
  const slug = profile.handle?.startsWith("@") ? profile.handle.slice(1) : profile.id;
  return `/spaces?view=profile&space=${encodeURIComponent(slug)}`;
}

export function renderUserSwitcherWidget(
  user: UserProfile,
  activeSpace?: SpaceProfile | string | null,
): string {
  if (typeof activeSpace === "string") {
    activeSpace = SPACES_LIST.find((s) => s.id === activeSpace) ?? null;
  }
  const displayAvatar = activeSpace ? activeSpace.avatar : user.avatar;
  const displayName = activeSpace ? activeSpace.name : user.name;
  const displayLabel = activeSpace
    ? `${activeSpace.badge} Space`
    : user.roleLabel;

  return `
    <div class="relative" id="user-menu-container">
      <!-- Outer Avatar Switcher Button (Clickable & Accessible) -->
      <button 
        id="user-menu-button"
        onclick="toggleUserMenuDrawer(event)"
        aria-expanded="false"
        aria-haspopup="dialog"
        aria-controls="user-menu-drawer"
        class="flex items-center gap-2.5 bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 hover:border-primary/40 p-1.5 pr-3 rounded-2xl transition-all cursor-pointer shadow-sm group focus:outline-none focus:ring-2 focus:ring-primary/40 select-none"
        title="Menu utilisateur et contexte (${escapeHtml(displayName)})"
      >
        <div class="relative shrink-0">
          <div class="w-8 h-8 rounded-xl ${activeSpace ? "bg-emerald-600/20 text-emerald-400 border border-emerald-500/30" : "bg-primary/20 text-primary border border-primary/30"} flex items-center justify-center font-bold text-sm shadow-inner">
            ${displayAvatar}
          </div>
          <!-- Real-time Presence Status Dot -->
          <span class="user-presence-dot absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-surface animate-pulse"></span>
        </div>

        <div class="hidden sm:flex flex-col text-left min-w-0 max-w-[120px]">
          <span class="font-bold text-xs text-on-surface leading-tight truncate">${escapeHtml(displayName)}</span>
          <span class="text-[10px] text-on-surface-variant truncate mt-0.5 font-medium">${escapeHtml(displayLabel)}</span>
        </div>

        <span class="material-symbols-outlined text-on-surface-variant text-base group-hover:text-on-surface transition-transform duration-200">expand_more</span>
      </button>


    </div>
  `;
}

// -----------------------------------------------------------------------------
// RIGHT USER-MENU DRAWER (Citadelle IAM mockup — slide-over "Compte & Profil")
// -----------------------------------------------------------------------------
/**
 * Tiroir utilisateur de droite, rendu au niveau de la page (jamais dans le
 * header : `backdrop-filter` y créerait un bloc conteneur pour `position:
 * fixed`). Aucune donnée inventée : identité, espaces et liens proviennent de
 * la session réelle. Les liens vers les sections Citadelle sans backend
 * (`preferences`, `audit`) ouvrent leurs placeholders.
 */
export function renderUserMenuDrawer(
  user: UserProfile,
  activeSpace?: SpaceProfile | string | null,
  availableSpaces?: readonly SpaceProfile[],
): string {
  if (!user || isGuestProfile(user)) return "";

  const spacesSource = availableSpaces ?? SPACES_LIST;
  if (typeof activeSpace === "string") {
    activeSpace = spacesSource.find((s) => s.id === activeSpace) ?? null;
  }
  const userSpaces = spacesSource.filter((space) => {
    if (user.role === "admin") return true;
    return space.ownerUserRole === user.role;
  });

  const displayName = activeSpace ? activeSpace.name : user.name;
  const displayLabel = activeSpace ? `${activeSpace.badge} Space` : user.roleLabel;
  // Acting-as un Space : le nom du tiroir lie vers le profil public du Space.
  const actingSpaceHref = spaceProfileHref(activeSpace);
  const userEmail = user.email || "Session authentifiée";
  const initials = (displayName || userEmail)
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";

  return `
    <div
      id="user-menu-backdrop"
      class="fixed inset-0 z-[140] bg-black/45 backdrop-blur-sm opacity-0 pointer-events-none transition-opacity duration-300"
      aria-hidden="true"
      onclick="closeUserMenuDrawer()"
    ></div>
    <aside
      id="user-menu-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-menu-drawer-title"
      inert
      aria-hidden="true"
      class="fixed inset-y-0 right-0 z-[150] flex w-full translate-x-full pointer-events-none flex-col justify-between gap-4 overflow-y-auto border-l border-outline-variant/50 bg-surface-container-low p-4 shadow-2xl transition-transform duration-300 ease-out sm:w-80"
    >
      <div class="flex flex-col gap-4">
        <div class="flex items-center justify-between px-1">
          <span id="user-menu-drawer-title" class="text-sm font-bold text-on-surface">Compte &amp; Profil</span>
          <button
            type="button"
            onclick="closeUserMenuDrawer()"
            aria-label="Fermer le menu utilisateur"
            class="flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant/50 bg-surface-container-lowest text-on-surface-variant transition-colors hover:bg-surface-container"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
          </button>
        </div>

        <!-- Carte 1 : profil réel + espaces disponibles -->
        <article class="flex flex-col gap-3 rounded-lg border border-outline-variant/50 bg-surface-container-lowest p-4 shadow-sm">
          <div class="flex items-center justify-between gap-2">
            <div class="flex min-w-0 items-center gap-3">
              <div class="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-variant text-base font-bold text-primary">
                ${escapeHtml(initials)}
                <span class="user-presence-dot absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-surface-container-lowest" aria-hidden="true"></span>
              </div>
              <div class="min-w-0">
                ${
                  actingSpaceHref
                    ? `<a href="${actingSpaceHref}" class="block truncate text-sm font-bold text-on-surface hover:text-primary hover:underline" title="Voir le profil public du Space">${escapeHtml(displayName)}</a>`
                    : `<span class="block truncate text-sm font-bold text-on-surface">${escapeHtml(displayName)}</span>`
                }
                <span class="block truncate text-[11px] text-on-surface-variant">${escapeHtml(userEmail)}</span>
                <span class="mt-0.5 inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">${escapeHtml(displayLabel)}</span>
              </div>
            </div>
            ${
              userSpaces.length > 0
                ? `<button
                    type="button"
                    id="user-menu-spaces-toggle"
                    onclick="toggleUserMenuSpaces(this)"
                    aria-expanded="false"
                    aria-controls="user-menu-spaces-list"
                    aria-label="Changer d'espace ou de compte"
                    class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface transition-colors hover:bg-surface-container-high"
                  >
                    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">expand_more</span>
                  </button>`
                : ""
            }
          </div>

          ${
            userSpaces.length > 0
              ? `<div id="user-menu-spaces-list" class="hidden flex-col gap-1 border-t border-outline-variant/50 pt-2">
                  <span class="px-1 text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">Espaces &amp; Organisations</span>

                  <button
                    type="button"
                    onclick="switchActiveSpace('none')"
                    class="flex w-full items-center justify-between gap-2 rounded-md p-2 text-left transition-colors hover:bg-surface-container-low ${!activeSpace ? "bg-surface-variant/70" : ""}"
                  >
                    <span class="flex min-w-0 items-center gap-2">
                      <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">${escapeHtml(user.avatar || "•")}</span>
                      <span class="min-w-0">
                        <span class="block truncate text-xs font-bold text-on-surface">${escapeHtml(user.name)}</span>
                        <span class="block truncate text-[10px] text-on-surface-variant">Compte personnel</span>
                      </span>
                    </span>
                    ${!activeSpace ? '<span class="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">check_circle</span>' : ""}
                  </button>

                  ${userSpaces
                    .map((space) => {
                      const isCurrent = activeSpace && activeSpace.id === space.id;
                      return `<button
                        type="button"
                        onclick="switchActiveSpace('${escapeHtml(space.id)}')"
                        class="flex w-full items-center justify-between gap-2 rounded-md p-2 text-left transition-colors hover:bg-surface-container-low ${isCurrent ? "bg-surface-variant/70" : ""}"
                      >
                        <span class="flex min-w-0 items-center gap-2">
                          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-xs font-bold text-on-surface">${escapeHtml(space.avatar || "•")}</span>
                          <span class="min-w-0">
                            <span class="block truncate text-xs font-bold text-on-surface">${escapeHtml(space.name)}</span>
                            <span class="block truncate text-[10px] text-on-surface-variant">${escapeHtml(space.handle || "")} · ${escapeHtml(space.badge)}</span>
                          </span>
                        </span>
                        ${isCurrent ? '<span class="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">check_circle</span>' : ""}
                      </button>`;
                    })
                    .join("")}
                </div>`
              : ""
          }
        </article>

        <!-- Carte 2 : accès rapides aux sections Citadelle -->
        <article class="flex flex-col gap-0.5 rounded-lg border border-outline-variant/50 bg-surface-container-lowest p-2 shadow-sm">
          <a href="/citadelle?tab=account" class="flex items-center justify-between gap-2 rounded-md p-2 text-left transition-colors hover:bg-surface-container-low">
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">settings</span></span>
              <span class="truncate text-xs font-semibold text-on-surface">Paramètres &amp; confidentialité</span>
            </span>
            <span class="material-symbols-outlined text-[18px] text-on-surface-variant" aria-hidden="true">chevron_right</span>
          </a>
          <a href="/citadelle?tab=security" class="flex items-center justify-between gap-2 rounded-md p-2 text-left transition-colors hover:bg-surface-container-low">
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">verified_user</span></span>
              <span class="truncate text-xs font-semibold text-on-surface">Sécurité &amp; MFA</span>
            </span>
            <span class="material-symbols-outlined text-[18px] text-on-surface-variant" aria-hidden="true">chevron_right</span>
          </a>
          <a href="/citadelle?tab=audit" class="flex items-center justify-between gap-2 rounded-md p-2 text-left transition-colors hover:bg-surface-container-low">
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">history</span></span>
              <span class="truncate text-xs font-semibold text-on-surface">Journal &amp; Clés API</span>
            </span>
            <span class="material-symbols-outlined text-[18px] text-on-surface-variant" aria-hidden="true">chevron_right</span>
          </a>
        </article>
      </div>

      <article class="rounded-lg border border-outline-variant/50 bg-surface-container-lowest p-2 shadow-sm">
        <button
          type="button"
          onclick="handleLogout()"
          class="flex w-full items-center gap-2 rounded-md p-2 text-left text-error transition-colors hover:bg-error-container/35"
        >
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-error-container/40 text-error"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span></span>
          <span class="text-xs font-semibold">Se déconnecter</span>
        </button>
      </article>
    </aside>
  `;
}

// -----------------------------------------------------------------------------
// MOBILE DRAWER COMPONENT (SHARED ACROSS TEMPLATES)
// -----------------------------------------------------------------------------
export function renderMobileDrawer(
  userOrHtml: UserProfile | string,
  activeRoute = "/",
  activeMode = "light",
  primaryNav?: ShellPrimaryNavViewModel,
  secondaryNav?: ShellSecondaryNavViewModel,
): string {
  // Pages servies sans ViewModel : le contenu historique est conservé dans le
  // même contrat de dialogue (aucune règle métier recalculée ici).
  if (typeof userOrHtml === "string") {
    return renderMobileDrawerPanel({ groups: [], rawHtml: userOrHtml, activeMode });
  }

  const items = (primaryNav?.items ?? []).filter((item) => item.visible);
  const buckets = new Map<string, MobileNavItem[]>();

  for (const item of items) {
    const key = item.group ?? "navigation";
    const bucket = buckets.get(key) ?? [];
    // Sous-menu à une profondeur : uniquement les actions réelles du BAC
    // courant, issues du même ViewModel que le rail desktop (D03/R5).
    const sameBac =
      secondaryNav &&
      (item.id === secondaryNav.bacId || isNavItemActive(item.route, activeRoute));
    const children: MobileNavItem[] | undefined = sameBac
      ? secondaryNav!.actions
          .filter((action) => action.route && action.route !== "#")
          .map((action) => ({
            id: action.id,
            label: action.label,
            href: action.route!,
            icon: action.icon,
            active: action.active ?? isNavItemActive(action.route!, activeRoute),
          }))
      : undefined;
    bucket.push({
      id: item.id,
      label: item.label,
      href: item.route,
      icon: item.icon,
      active: item.active,
      children,
    });
    buckets.set(key, bucket);
  }

  const groups: MobileNavGroup[] = Array.from(buckets, ([id, groupItems]) => ({
    id,
    label: groupLabel(id),
    items: groupItems,
  }));

  // Repli sans configuration : destinations minimales, sans aucune projection
  // d'autorisation locale (AC-01). L'état actif vient du helper partagé.
  if (groups.length === 0) {
    const fallback: MobileNavItem[] = [
      { id: "home", label: "Accueil", href: "/", icon: "home", active: isNavItemActive("/", activeRoute) },
      {
        id: "spaces",
        label: "Espaces",
        href: "/spaces",
        icon: "workspaces",
        active: isNavItemActive("/spaces", activeRoute),
      },
    ];
    if (isGuestProfile(userOrHtml)) {
      fallback.push({
        id: "login",
        label: "Connexion",
        href: `/login?next=${encodeURIComponent(activeRoute || "/")}`,
        icon: "login",
        active: false,
      });
    }
    groups.push({ id: "navigation", label: "Navigation", items: fallback });
  }

  return renderMobileDrawerPanel({ groups, activeMode });
}

function groupLabel(id: string): string {
  const known: Record<string, string> = {
    navigation: "Navigation",
    applications: "Applications",
    general: "Navigation générale",
  };
  return known[id] ?? id.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

// -----------------------------------------------------------------------------
// MOBILE BOTTOM NAVIGATION BAR (FIXED BOTTOM BAR WITH 5 CANONICAL ACTIONS)
// -----------------------------------------------------------------------------
/**
 * True for the anonymous navigation profile (see ANONYMOUS_NAV_PROFILE).
 * Centralizes the guest check so no renderer branch re-derives it from
 * roles, cookies or localStorage.
 */
function isGuestProfile(user?: UserProfile): boolean {
  return !!user && user.id === "guest";
}

export function renderMobileCreateSheet(user?: UserProfile): string {
  // Guests get a login prompt, never member-only creation shortcuts
  // (/spaces?view=new, /portfolio?view=all, /beam, /booking, /imperia?tab=policies).
  if (isGuestProfile(user)) {
    return `
    <div id="mobile-create-sheet" class="fixed inset-0 z-[110] hidden bg-black/60 backdrop-blur-sm items-end sm:items-center justify-center transition-opacity duration-300 animate-fade-in" onclick="toggleMobileCreateSheet()">
      <div class="w-full max-w-lg sm:max-w-md bg-surface-container-high rounded-t-3xl sm:rounded-2xl p-5 border-t sm:border border-outline-variant/25 shadow-2xl overflow-hidden animate-slide-up-mobile pb-8 sm:pb-5" onclick="event.stopPropagation()">
        <div class="bottom-sheet-handle sm:hidden"></div>
        <div class="text-center space-y-4 py-4">
          <div class="text-3xl">🔒</div>
          <h3 class="font-bold text-sm text-on-surface">Connectez-vous pour créer</h3>
          <p class="text-[11px] text-on-surface-variant">Publications, espaces, réservations et votes nécessitent un compte.</p>
          <a href="/login?next=/" class="inline-block px-4 py-2 rounded-xl bg-primary-solid text-on-primary text-xs font-bold">Se connecter</a>
        </div>
      </div>
    </div>
  `;
  }
  return `
    <div id="mobile-create-sheet" class="fixed inset-0 z-[110] hidden bg-black/60 backdrop-blur-sm items-end sm:items-center justify-center transition-opacity duration-300 animate-fade-in" onclick="toggleMobileCreateSheet()">
      <div class="w-full max-w-lg sm:max-w-md bg-surface-container-high rounded-t-3xl sm:rounded-2xl p-5 border-t sm:border border-outline-variant/25 shadow-2xl max-h-[85vh] flex flex-col justify-between overflow-hidden animate-slide-up-mobile pb-8 sm:pb-5" onclick="event.stopPropagation()">
        <!-- Bottom Sheet Handle -->
        <div class="bottom-sheet-handle sm:hidden"></div>

        <div class="space-y-4">
          <div class="flex items-center justify-between border-b border-outline-variant/20 pb-3">
            <div class="flex items-center gap-2">
              <div class="w-8 h-8 rounded-xl bg-primary/20 text-primary flex items-center justify-center font-bold">
                <span class="material-symbols-outlined text-lg">add_circle</span>
              </div>
              <div>
                <h3 class="font-bold text-sm text-on-surface">Création Rapide</h3>
                <p class="text-[10px] text-on-surface-variant">Sélectionnez une action à exécuter</p>
              </div>
            </div>
            <button onclick="toggleMobileCreateSheet()" class="w-8 h-8 rounded-full hover:bg-surface-variant/50 text-on-surface-variant hover:text-on-surface flex items-center justify-center transition font-bold text-base cursor-pointer">&times;</button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[60vh] overflow-y-auto no-scrollbar">
            <!-- Action 1: Feed Post -->
            <button onclick="openFeedComposer()" class="flex items-center gap-3 p-3 rounded-2xl bg-surface-container hover:bg-surface-variant/40 border border-outline-variant/15 transition text-left cursor-pointer group">
              <div class="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center text-lg shrink-0 group-hover:scale-105 transition-transform">
                ✏️
              </div>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-xs text-on-surface">Publier un message</p>
                <p class="text-[10px] text-on-surface-variant/80 truncate">Partager une actualité sur le fil</p>
              </div>
            </button>

            <!-- Action 2: New Space -->
            <a href="/spaces?view=new" onclick="toggleMobileCreateSheet()" class="flex items-center gap-3 p-3 rounded-2xl bg-surface-container hover:bg-surface-variant/40 border border-outline-variant/15 transition text-left group">
              <div class="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-lg shrink-0 group-hover:scale-105 transition-transform">
                📁
              </div>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-xs text-on-surface">Créer un Espace</p>
                <p class="text-[10px] text-on-surface-variant/80 truncate">Nouvel atelier ou équipe</p>
              </div>
            </a>

            <!-- Action 3: New Creation Portfolio -->
            <a href="/portfolio?view=all" onclick="toggleMobileCreateSheet()" class="flex items-center gap-3 p-3 rounded-2xl bg-surface-container hover:bg-surface-variant/40 border border-outline-variant/15 transition text-left group">
              <div class="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center text-lg shrink-0 group-hover:scale-105 transition-transform">
                🎨
              </div>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-xs text-on-surface">Gérer le catalogue</p>
                <p class="text-[10px] text-on-surface-variant/80 truncate">Galerie & créations</p>
              </div>
            </a>

            <!-- Action 4: New Message Beam -->
            <a href="/beam?view=channels" onclick="toggleMobileCreateSheet()" class="flex items-center gap-3 p-3 rounded-2xl bg-surface-container hover:bg-surface-variant/40 border border-outline-variant/15 transition text-left group">
              <div class="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center text-lg shrink-0 group-hover:scale-105 transition-transform">
                💬
              </div>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-xs text-on-surface">Nouveau Salon</p>
                <p class="text-[10px] text-on-surface-variant/80 truncate">Canal de discussion en direct</p>
              </div>
            </a>

            <!-- Action 5: Book Slot -->
            <a href="/booking" onclick="toggleMobileCreateSheet()" class="flex items-center gap-3 p-3 rounded-2xl bg-surface-container hover:bg-surface-variant/40 border border-outline-variant/15 transition text-left group">
              <div class="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center text-lg shrink-0 group-hover:scale-105 transition-transform">
                📅
              </div>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-xs text-on-surface">Prendre Rendez-vous</p>
                <p class="text-[10px] text-on-surface-variant/80 truncate">Réserver un créneau</p>
              </div>
            </a>

            <!-- Action 6: Imperia Proposal -->
            <a href="/imperia?tab=policies" onclick="toggleMobileCreateSheet()" class="flex items-center gap-3 p-3 rounded-2xl bg-surface-container hover:bg-surface-variant/40 border border-outline-variant/15 transition text-left group">
              <div class="w-10 h-10 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center text-lg shrink-0 group-hover:scale-105 transition-transform">
                🏛️
              </div>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-xs text-on-surface">Créer une politique</p>
                <p class="text-[10px] text-on-surface-variant/80 truncate">Politiques de gouvernance</p>
              </div>
            </a>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderMobileNotificationsSheet(user?: UserProfile): string {
  // Guests have no personal notifications: render the empty state directly
  // instead of fabricated items linking to /beam, /imperia or /booking.
  if (isGuestProfile(user)) {
    return `
    <div id="mobile-notifications-sheet" class="fixed inset-0 z-[110] hidden bg-black/60 backdrop-blur-sm items-end sm:items-center justify-center transition-opacity duration-300 animate-fade-in" onclick="toggleMobileNotificationsSheet()">
      <div class="w-full max-w-lg sm:max-w-md bg-surface-container-high rounded-t-3xl sm:rounded-2xl p-5 border-t sm:border border-outline-variant/25 shadow-2xl overflow-hidden animate-slide-up-mobile pb-8 sm:pb-5" onclick="event.stopPropagation()">
        <div class="bottom-sheet-handle sm:hidden"></div>
        <div class="text-center py-10 space-y-2">
          <span class="material-symbols-outlined text-4xl text-primary/40">notifications_off</span>
          <p class="font-bold text-xs text-on-surface">Connectez-vous pour vos alertes</p>
          <p class="text-[10px] text-on-surface-variant">Les notifications personnelles nécessitent un compte.</p>
          <a href="/login?next=/" class="inline-block mt-2 px-4 py-2 rounded-xl bg-primary-solid text-on-primary text-xs font-bold">Se connecter</a>
        </div>
      </div>
    </div>
  `;
  }
  return `
    <div id="mobile-notifications-sheet" class="fixed inset-0 z-[110] hidden bg-black/60 backdrop-blur-sm items-end sm:items-center justify-center transition-opacity duration-300 animate-fade-in" onclick="toggleMobileNotificationsSheet()">
      <div class="w-full max-w-lg sm:max-w-md bg-surface-container-high rounded-t-3xl sm:rounded-2xl p-5 border-t sm:border border-outline-variant/25 shadow-2xl max-h-[85vh] flex flex-col justify-between overflow-hidden animate-slide-up-mobile pb-8 sm:pb-5" onclick="event.stopPropagation()">
        <!-- Bottom Sheet Handle -->
        <div class="bottom-sheet-handle sm:hidden"></div>

        <div class="space-y-4 flex-1 flex flex-col min-h-0">
          <div class="flex items-center justify-between border-b border-outline-variant/20 pb-3">
            <div class="flex items-center gap-2">
              <div class="w-8 h-8 rounded-xl bg-primary/20 text-primary flex items-center justify-center font-bold">
                <span class="material-symbols-outlined text-lg">notifications</span>
              </div>
              <div>
                <h3 class="font-bold text-sm text-on-surface">Notifications</h3>
                <p class="text-[10px] text-on-surface-variant">Activités et alertes récentes</p>
              </div>
            </div>

            <button onclick="toggleMobileNotificationsSheet()" class="w-8 h-8 rounded-full hover:bg-surface-variant/50 text-on-surface-variant hover:text-on-surface flex items-center justify-center transition font-bold text-base cursor-pointer">&times;</button>
          </div>

          <!-- Aucun backend de notifications : état vide explicite, jamais
               d'activités inventées (messages, votes, rendez-vous fictifs). -->
          <div class="text-center py-10 space-y-2">
            <span class="material-symbols-outlined text-4xl text-primary/40">notifications_off</span>
            <p class="font-bold text-xs text-on-surface">Aucune notification</p>
            <p class="text-[10px] text-on-surface-variant">Le centre de notifications n'est pas encore disponible sur cette instance.</p>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderMobileBottomNav(
  activeRoute: string = "/",
  user?: UserProfile,
  activeSpace?: SpaceProfile | string | null,
  primaryNav?: ShellPrimaryNavViewModel,
): string {
  // Un seul calcul d'état actif, partagé avec le rail desktop (D04/AC-03).
  // La barre reprend les 5 cibles de la maquette Citadelle IAM : Accueil,
  // Recherche, Créer, Activités, Compte. L'encoche SVG est dessinée sous
  // l'item marqué `aria-current="page"` (ou à défaut le premier item page).
  const activeId = primaryNav?.activeItemId;
  const isHome = isNavItemActive("/", activeRoute) || activeId === "home";
  const isSearch = activeRoute.startsWith("/search");
  const isSolara = activeRoute.startsWith("/solara");
  // Le compte s'adapte au contexte courant : acting-as un Space, il pointe
  // vers le profil public du Space ; sinon vers la page de profil du BAC
  // courant quand elle existe (Solara), sinon la page Compte de Citadelle.
  // Le tiroir utilisateur reste accessible depuis la pastille du header.
  const actingSpaceHref = spaceProfileHref(activeSpace);
  const isAccount = actingSpaceHref
    ? activeRoute.startsWith("/spaces") && /[?&]view=profile(?:&|$)/.test(activeRoute)
    : isSolara
      ? isNavItemActive("/solara?view=profile", activeRoute)
      : activeRoute.startsWith("/citadelle");
  const accountHref =
    actingSpaceHref ??
    (isSolara ? "/solara?view=profile" : "/citadelle?tab=account");
  const isActivity =
    isSolara && /[?&]view=activity(?:&|$)/.test(activeRoute);
  const isGuest = isGuestProfile(user);

  const itemClass = (active: boolean) =>
    `mobile-nav-item mx-nav-bottom-hit flex h-full w-full max-w-none flex-col items-center justify-end gap-1 transition-colors duration-150 active:scale-90 ${active ? "text-primary" : "text-on-surface-variant"}`;
  const iconClass = (active: boolean) =>
    `mobile-nav-icon material-symbols-outlined text-[22px] transition-opacity duration-200 ${active ? "opacity-0" : ""}`;
  const labelClass = (active: boolean) =>
    `mobile-nav-label text-[11px] font-body leading-none mx-nav-bottom-label ${active ? "font-semibold text-primary" : "font-medium"}`;

  return `
    <!-- Extra Mobile Sheets -->
    ${renderMobileCreateSheet(user)}
    ${renderMobileNotificationsSheet(user)}

    <!-- Bottom Navigation Bar (5 Canonical Items) — encoche liquide -->
    <nav
      aria-label="Navigation mobile inférieure"
      data-mobile-bottom-nav
      class="mobile-bottom-nav md:hidden select-none"
    >
      <svg class="mobile-nav-svg" aria-hidden="true">
        <path data-mobile-nav-fill fill="var(--mobile-nav-bg)"></path>
        <path data-mobile-nav-stroke fill="none" stroke="var(--mobile-nav-border)" stroke-opacity="0.55" stroke-width="1"></path>
      </svg>
      <div class="mobile-nav-pill" data-mobile-nav-pill aria-hidden="true">
        <span class="material-symbols-outlined" data-mobile-pill-icon>${isSearch ? "search" : isAccount ? "person" : isActivity ? "history" : "home"}</span>
      </div>

      <div class="relative z-20 grid h-full grid-cols-5 items-end pb-2">

        <!-- 1. Accueil -->
        <a
          href="/"
          data-mobile-index="0"
          data-mobile-icon="home"
          data-mobile-page="true"
          class="${itemClass(isHome)}"
          title="Accueil"
          aria-label="Accueil"${isHome ? ' aria-current="page"' : ""}
        >
          <span class="${iconClass(isHome)}">home</span>
          <span class="${labelClass(isHome)}">Accueil</span>
        </a>

        <!-- 2. Recherche (page dédiée, style TikTok) -->
        <a
          href="/search"
          data-mobile-index="1"
          data-mobile-icon="search"
          data-mobile-page="true"
          class="${itemClass(isSearch)} cursor-pointer"
          title="Recherche"
          aria-label="Ouvrir la page de recherche"${isSearch ? ' aria-current="page"' : ""}
        >
          <span class="${iconClass(isSearch)}">search</span>
          <span class="${labelClass(isSearch)}">Recherche</span>
        </a>

        <!-- 3. Créer (feuille de création rapide) -->
        <button
          type="button"
          id="mobile-create-trigger"
          data-overlay-trigger="mobile-create-sheet"
          onclick="toggleMobileCreateSheet(this)"
          data-mobile-index="2"
          data-mobile-icon="add"
          data-mobile-page="false"
          class="${itemClass(false)} cursor-pointer"
          title="Créer"
          aria-label="Ouvrir la création rapide"
        >
          <span class="${iconClass(false)}">add</span>
          <span class="${labelClass(false)}">Créer</span>
        </button>

        <!-- 4. Activités (page Solara dédiée, style TikTok) -->
        <a
          href="${isGuest ? "/login?next=%2Fsolara%3Fview%3Dactivity" : "/solara?view=activity"}"
          data-mobile-index="3"
          data-mobile-icon="history"
          data-mobile-page="true"
          class="${itemClass(isActivity)} cursor-pointer"
          title="Activités"
          aria-label="Ouvrir la page d'activité"${isActivity ? ' aria-current="page"' : ""}
        >
          <span class="${iconClass(isActivity)}">history</span>
          <span class="${labelClass(isActivity)}">Activités</span>
        </a>

        <!-- 5. Compte (profil du BAC courant, tiroir via l'avatar du header) -->
        ${isGuest ? `
        <a
          href="/login?next=${encodeURIComponent(activeRoute || "/")}"
          data-mobile-index="4"
          data-mobile-icon="login"
          data-mobile-page="true"
          class="${itemClass(false)} cursor-pointer"
          title="Se connecter"
          aria-label="Se connecter"
        >
          <span class="${iconClass(false)}">login</span>
          <span class="${labelClass(false)}">Connexion</span>
        </a>` : `
        <a
          href="${accountHref}"
          data-mobile-index="4"
          data-mobile-icon="person"
          data-mobile-page="true"
          class="${itemClass(isAccount)} cursor-pointer"
          title="Compte &amp; Profil"
          aria-label="Ouvrir mon profil"${isAccount ? ' aria-current="page"' : ""}
        >
          <span class="${iconClass(isAccount)}">person</span>
          <span class="${labelClass(isAccount)}">Compte</span>
        </a>`}

      </div>
    </nav>
  `;
}

// -----------------------------------------------------------------------------
// HEADER SEARCH & DEV INSPECTOR TRIGGER CONTROLS (PRE-PRODUCTION GRADE)
// -----------------------------------------------------------------------------
export function renderHeaderSearchAndDevControls(): string {
  return `
    <!-- Quick Command Search Trigger (Ctrl/⌘+K) — toujours présent, libellé replié sous xl -->
    <button
      type="button"
      onclick="openCommandPalette(this)"
      class="flex items-center gap-1.5 sm:gap-2 bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 hover:border-primary/40 px-2 sm:px-3 py-1.5 min-h-[36px] rounded-xl text-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shadow-inner group select-none min-w-0"
      title="Recherche globale (Ctrl+K / ⌘K)"
      aria-label="Rechercher une application (Ctrl+K)"
      aria-controls="mosaix-cmd-palette"
      aria-keyshortcuts="Control+K Meta+K"
      aria-expanded="false"
    >
      <span class="material-symbols-outlined text-base text-primary group-hover:scale-110 transition-transform" aria-hidden="true">search</span>
      <span class="font-medium hidden xl:inline truncate">Rechercher une application…</span>
      <kbd class="hidden 2xl:inline-block px-1.5 py-0.5 rounded bg-surface-container-highest border border-outline-variant/30 text-[10px] font-mono text-on-surface-variant font-bold">⌘K</kbd>
    </button>
  `;
}

// -----------------------------------------------------------------------------
// COMMAND PALETTE SPOTLIGHT MODAL (⌘K / CTRL+K)
// -----------------------------------------------------------------------------
export function renderCommandPaletteModal(
  primaryNav?: ShellPrimaryNavViewModel,
  user?: UserProfile,
): string {
  // D01/D02 : la palette consomme la même projection que le rail, dans le
  // même ordre. Aucune application masquée par la politique d'accès n'est
  // proposée ici.
  const visibleApps = primaryNav
    ? appsInOrder(primaryNav.items.map((item) => item.id))
    : appsInOrder(getUserAllowedBacs(user));

  return `
    <!-- Command Palette Overlay -->
    <div id="mosaix-cmd-palette" class="mosaix-overlay fixed inset-0 z-[200] hidden bg-black/60 backdrop-blur-md items-end sm:items-start justify-center p-0 sm:p-6 md:p-20 animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="mosaix-cmd-title" onclick="closeCommandPalette()">
      <div class="w-full max-w-2xl bg-surface-container-high border-t sm:border border-outline-variant/30 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] sm:max-h-[80vh] transition-all duration-200 animate-slide-up-mobile pb-6 sm:pb-0" onclick="event.stopPropagation()">
        <!-- Mobile Bottom Sheet Handle -->
        <div class="bottom-sheet-handle sm:hidden mt-3 mb-1"></div>

        <!-- Search Input Bar -->
        <div class="p-3.5 sm:p-4 border-b border-outline-variant/20 flex items-center gap-3 bg-surface-container">
          <span class="material-symbols-outlined text-primary text-xl" aria-hidden="true">search</span>
          <h2 id="mosaix-cmd-title" class="sr-only">Recherche globale</h2>
          <input
            type="text"
            id="mosaix-cmd-input"
            placeholder="Rechercher une application…"
            autocomplete="off"
            role="combobox"
            aria-expanded="true"
            aria-controls="mosaix-cmd-results"
            aria-autocomplete="list"
            class="w-full bg-transparent border-none text-sm font-medium text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none"
            oninput="filterCommandPalette(this.value)"
            onkeydown="handleCommandPaletteKeydown(event)"
          />
          <kbd class="px-2 py-1 rounded bg-surface-container-highest border border-outline-variant/30 text-[10px] font-mono text-on-surface-variant hidden sm:inline-block">ESC</kbd>
          <button type="button" onclick="closeCommandPalette()" class="p-1 min-h-[32px] min-w-[32px] text-on-surface-variant hover:text-on-surface text-sm font-bold" aria-label="Fermer la recherche globale">&times;</button>
        </div>

        <p id="mosaix-cmd-count" class="sr-only" aria-live="polite"></p>
        <div id="mosaix-cmd-results" class="p-3 overflow-y-auto space-y-4 flex-1 divide-y divide-outline-variant/10" role="listbox" aria-label="Résultats de la recherche">

          <!-- Category 1: Applications BAC -->
          <div class="space-y-1 pt-1" data-cmd-section="apps">
            <p class="text-[10px] font-bold text-primary uppercase tracking-wider px-2 mb-1">Vos Applications &amp; Outils</p>
            ${visibleApps
              .map(
                (app) => `
              <a href="${app.route}" class="cmd-item flex items-center justify-between p-2.5 rounded-xl hover:bg-primary/10 transition group text-xs font-semibold text-on-surface">
                <div class="flex items-center gap-3">
                  <span class="text-lg p-1.5 rounded-lg bg-surface-container border border-outline-variant/20">${renderBacIcon(app.icon)}</span>
                  <div>
                    <p class="font-bold text-on-surface group-hover:text-primary transition">${escapeHtml(app.name)}</p>
                    <p class="text-[10px] text-on-surface-variant">${escapeHtml(app.description || app.category)}</p>
                  </div>
                </div>
                <span class="text-[10px] text-on-surface-variant font-medium group-hover:text-primary">Ouvrir &rarr;</span>
              </a>
            `,
              )
              .join("")}
          </div>

          <!-- Category 3: Actions Système & Dev Tools -->
          <div class="space-y-1 pt-3" data-cmd-section="preferences">
            <p class="text-[10px] font-bold text-primary uppercase tracking-wider px-2 mb-1">Préférences &amp; Thèmes</p>

            <button onclick="setTheme('dark'); closeCommandPalette();" class="cmd-item w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-primary/10 transition group text-xs font-semibold text-on-surface text-left">
              <div class="flex items-center gap-3">
                <span class="material-symbols-outlined text-primary text-base">dark_mode</span>
                <span>Activer le Mode Sombre</span>
              </div>
              <span class="text-[10px] text-on-surface-variant">Thème</span>
            </button>

            <button onclick="setTheme('light'); closeCommandPalette();" class="cmd-item w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-primary/10 transition group text-xs font-semibold text-on-surface text-left">
              <div class="flex items-center gap-3">
                <span class="material-symbols-outlined text-primary text-base">light_mode</span>
                <span>Activer le Mode Clair</span>
              </div>
              <span class="text-[10px] text-on-surface-variant">Thème</span>
            </button>

            <button onclick="setTheme('system'); closeCommandPalette();" class="cmd-item w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-primary/10 transition group text-xs font-semibold text-on-surface text-left">
              <div class="flex items-center gap-3">
                <span class="material-symbols-outlined text-primary text-base">desktop_windows</span>
                <span>Thème Automatique (Système OS)</span>
              </div>
              <span class="text-[10px] text-on-surface-variant">Thème</span>
            </button>
          </div>
          <p id="mosaix-cmd-empty" class="hidden text-center py-8 text-xs text-on-surface-variant italic" role="status">Aucun résultat pour cette recherche.</p>

        </div>

        <!-- Footer Shortcuts Legend -->
        <div class="p-3 border-t border-outline-variant/20 bg-surface-container flex items-center justify-between text-[11px] text-on-surface-variant">
          <div class="flex items-center gap-3">
            <span><kbd class="px-1 py-0.5 rounded bg-surface-container-highest text-[9px]">↑</kbd> <kbd class="px-1 py-0.5 rounded bg-surface-container-highest text-[9px]">↓</kbd> Naviguer</span>
            <span><kbd class="px-1 py-0.5 rounded bg-surface-container-highest text-[9px]">↵</kbd> Sélectionner</span>
          </div>
          <span>MosaiX Command Palette v1.2</span>
        </div>

      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// DEVELOPER & SYSTEM INSPECTOR DRAWER (FEATURE FLAGS & BAC MATRIX)
// -----------------------------------------------------------------------------
export function renderDevInspectorDrawer(): string {
  const flagsList = Object.entries(DEFAULT_PLATFORM_FLAGS);

  return `
    <!-- Dev Inspector Drawer Overlay -->
    <div id="mosaix-dev-inspector" class="fixed inset-0 z-[200] hidden bg-black/60 backdrop-blur-sm items-end sm:justify-end animate-fade-in" onclick="closeDevInspector()">
      <div class="w-full sm:max-w-xl bg-surface-container-high border-t sm:border-l border-outline-variant/30 max-h-[90vh] sm:max-h-none sm:h-full rounded-t-3xl sm:rounded-none shadow-2xl flex flex-col justify-between overflow-hidden animate-slide-up-mobile pb-6 sm:pb-0" onclick="event.stopPropagation()">
        <!-- Mobile Bottom Sheet Handle -->
        <div class="bottom-sheet-handle sm:hidden mt-3 mb-1"></div>

        <!-- Drawer Header -->
        <div class="p-4 border-b border-outline-variant/20 flex items-center justify-between bg-surface-container">
          <div class="flex items-center gap-2.5">
            <span class="w-3 h-3 rounded-full bg-emerald-400 animate-pulse"></span>
            <h2 class="font-bold text-sm text-on-surface flex items-center gap-2">
              <span class="material-symbols-outlined text-primary text-lg">terminal</span>
              Inspecteur Développeur & Health Console
            </h2>
          </div>
          <button onclick="closeDevInspector()" class="p-1.5 rounded-lg hover:bg-surface-variant/40 text-on-surface-variant hover:text-on-surface transition font-bold">&times;</button>
        </div>

        <!-- Tab Controls -->
        <div class="flex items-center border-b border-outline-variant/20 bg-surface-container-low px-4 gap-2 text-xs font-semibold">
          <button onclick="switchDevTab('bacs')" id="dev-tab-btn-bacs" class="dev-tab-btn px-3 py-2.5 border-b-2 border-primary text-primary transition cursor-pointer">
            Applications (${apps.length})
          </button>
          <button onclick="switchDevTab('flags')" id="dev-tab-btn-flags" class="dev-tab-btn px-3 py-2.5 border-b-2 border-transparent text-on-surface-variant hover:text-on-surface transition cursor-pointer">
            Feature Flags (${flagsList.length})
          </button>
          <button onclick="switchDevTab('system')" id="dev-tab-btn-system" class="dev-tab-btn px-3 py-2.5 border-b-2 border-transparent text-on-surface-variant hover:text-on-surface transition cursor-pointer">
            Santé & Persistance
          </button>
        </div>

        <!-- Tab 1: BAC Bounded Contexts -->
        <div id="dev-tab-content-bacs" class="p-4 overflow-y-auto flex-1 space-y-3">
          <p class="text-[11px] text-on-surface-variant">Statut d'exécution et contrats d'interface des Bounded Contexts (BACs) :</p>
          <div class="space-y-2">
            ${apps
              .map(
                (app) => `
              <div class="p-3 rounded-xl bg-surface-container border border-outline-variant/20 flex items-center justify-between">
                <div class="flex items-center gap-3">
                  <span class="text-xl p-1.5 rounded-lg bg-surface-container-highest">${renderBacIcon(app.icon)}</span>
                  <div>
                    <h4 class="font-bold text-xs text-on-surface">${escapeHtml(app.name)}</h4>
                    <p class="text-[10px] text-on-surface-variant font-mono">${app.id} • ${app.route}</p>
                  </div>
                </div>
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">SQL Actif</span>
                  <a href="${app.route}" class="p-1 rounded hover:bg-surface-variant/40 text-primary text-xs" title="Ouvrir application">&rarr;</a>
                </div>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>

        <!-- Tab 2: Feature Flags Switchboard -->
        <div id="dev-tab-content-flags" class="p-4 overflow-y-auto flex-1 space-y-3 hidden">
          <p class="text-[11px] text-on-surface-variant">Basculez les fonctionnalités en direct sans redémarrer le serveur :</p>
          <div class="space-y-2">
            ${flagsList
              .map(
                ([key, flag]) => `
              <div class="p-3 rounded-xl bg-surface-container border border-outline-variant/20 flex items-center justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-xs font-bold text-on-surface truncate">${key}</span>
                    <span class="px-1.5 py-0.2 rounded text-[8px] font-semibold bg-primary/10 text-primary border border-primary/20 shrink-0">${flag.category}</span>
                  </div>
                  <p class="text-[10px] text-on-surface-variant mt-0.5">${escapeHtml(flag.description)}</p>
                </div>
                <label class="relative inline-flex items-center cursor-pointer shrink-0">
                  <input type="checkbox" ${flag.value ? "checked" : ""} onchange="toggleFeatureFlag('${key}', this.checked)" class="sr-only peer">
                  <div class="w-9 h-5 bg-surface-container-highest peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary-solid"></div>
                </label>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>

        <!-- Tab 3: System Health & Persistence -->
        <div id="dev-tab-content-system" class="p-4 overflow-y-auto flex-1 space-y-4 hidden">
          <div class="p-4 rounded-xl bg-surface-container border border-outline-variant/20 space-y-3">
            <h3 class="font-bold text-xs text-on-surface flex items-center gap-2">
              <span class="material-symbols-outlined text-primary text-base">database</span>
              Base de Données & Stockage SQL
            </h3>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="p-2 rounded bg-surface-container-low border border-outline-variant/10">
                <span class="text-[10px] text-on-surface-variant block">Moteur Persistant</span>
                <span class="font-bold text-emerald-400">SQLite / PostgreSQL</span>
              </div>
              <div class="p-2 rounded bg-surface-container-low border border-outline-variant/10">
                <span class="text-[10px] text-on-surface-variant block">Sécurité Webhooks</span>
                <span class="font-bold text-primary">HMAC-SHA256 Actif</span>
              </div>
              <div class="p-2 rounded bg-surface-container-low border border-outline-variant/10">
                <span class="text-[10px] text-on-surface-variant block">Challenge MFA</span>
                <span class="font-bold text-emerald-400">TOTP Intercepteur OK</span>
              </div>
              <div class="p-2 rounded bg-surface-container-low border border-outline-variant/10">
                <span class="text-[10px] text-on-surface-variant block">Identifiants Uniques</span>
                <span class="font-bold text-primary">Crypto.randomUUID</span>
              </div>
            </div>
          </div>

          <div class="p-4 rounded-xl bg-surface-container border border-outline-variant/20 space-y-2">
            <h3 class="font-bold text-xs text-on-surface flex items-center gap-2">
              <span class="material-symbols-outlined text-primary text-base">memory</span>
              Performance du Serveur Express/SSR
            </h3>
            <div class="text-xs text-on-surface-variant space-y-1">
              <div class="flex justify-between"><span>Port d'écoute :</span><span class="font-mono text-on-surface">3000</span></div>
              <div class="flex justify-between"><span>Architecture :</span><span class="font-mono text-on-surface">Hexagonale (Ports / Adapters)</span></div>
              <div class="flex justify-between"><span>Thème dynamique :</span><span class="font-mono text-primary">Midnight Pulse</span></div>
            </div>
          </div>
        </div>

        <!-- Drawer Footer -->
        <div class="p-3 border-t border-outline-variant/20 bg-surface-container flex items-center justify-between text-[11px] text-on-surface-variant">
          <span>MosaiX Dev Tools v1.5</span>
          <button onclick="closeDevInspector()" class="px-3 py-1 rounded-lg bg-surface-variant/40 hover:bg-surface-variant/60 text-on-surface transition font-semibold">Fermer</button>
        </div>

      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// MAINTENANCE MODE PAGE (FEAT-01)
// -----------------------------------------------------------------------------
export function renderMaintenancePage(
  reason?: string,
  estimatedDurationMinutes?: number,
): string {
  const safeReason = escapeHtml(
    reason ||
      "Maintenance programmée de la plateforme MosaiX pour optimisation et mise à niveau des services.",
  );
  const duration = estimatedDurationMinutes ?? 30;

  return `
    <div class="min-h-screen flex items-center justify-center p-6 bg-surface-container-lowest text-on-surface">
      <div class="max-w-lg w-full p-8 rounded-3xl bg-surface-container-low/90 backdrop-blur-2xl border border-amber-500/30 shadow-2xl text-center space-y-6">
        <div class="w-20 h-20 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto text-4xl shadow-lg shadow-amber-500/10">
          <span class="material-symbols-outlined text-4xl">engineering</span>
        </div>

        <div class="space-y-2">
          <span class="px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-amber-500/10 border border-amber-500/30 text-amber-300">
            Mode Maintenance Actif
          </span>
          <h1 class="text-2xl font-bold tracking-tight text-on-surface">Plateforme Momentanément Indisponible</h1>
          <p class="text-sm text-on-surface-variant leading-relaxed">${safeReason}</p>
        </div>

        <div class="p-4 rounded-xl bg-surface-container border border-outline-variant/20 flex items-center justify-around text-xs">
          <div>
            <span class="text-on-surface-variant block text-[10px] uppercase">Durée estimée</span>
            <span class="font-bold text-amber-400 font-mono text-sm">~ ${duration} min</span>
          </div>
          <div class="w-px h-8 bg-outline-variant/20"></div>
          <div>
            <span class="text-on-surface-variant block text-[10px] uppercase">Statut Services</span>
            <span class="font-bold text-emerald-400 font-mono text-sm">Sécurisés</span>
          </div>
        </div>

        <div class="text-xs text-on-surface-variant/80 space-y-3">
          <p>Les administrateurs peuvent se connecter avec leurs identifiants de gouvernance ou utiliser les en-têtes d'authentification privilégiés.</p>
          <div class="flex items-center justify-center gap-3 pt-2">
            <a href="/citadelle?tab=account" class="px-4 py-2 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-xs font-semibold transition">
              Connexion Administrateur
            </a>
            <button onclick="window.location.reload()" class="px-4 py-2 rounded-xl bg-surface-variant/40 hover:bg-surface-variant/60 text-on-surface text-xs font-semibold transition">
              Actualiser
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// TOAST NOTIFICATION CONTAINER & CLIENT JS
// -----------------------------------------------------------------------------
export function renderToastContainer(): string {
  return `
    <div id="mosaix-toast-container" class="fixed top-4 right-4 z-[300] flex flex-col gap-2 pointer-events-none"></div>
  `;
}

export function renderBacAdminSafely(
  appId: string,
  _contributions: unknown[] = [],
): string {
  const cleanId = (appId || "").replace(/^@(?:apps|ijideals)\//, "");
  const icon = shellRegistry.getIconForBac(cleanId, "📦");
  const title = cleanId.charAt(0).toUpperCase() + cleanId.slice(1);

  return `
    <div class="space-y-6 max-w-4xl mx-auto">
      <div class="p-6 rounded-3xl bg-surface-container/60 border border-outline-variant/20 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div class="flex items-center gap-4">
          <div class="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center text-3xl shadow-inner">
            ${renderBacIcon(icon)}
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h2 class="text-xl font-bold text-on-surface">${escapeHtml(title)}</h2>
              <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                En ligne
              </span>
            </div>
            <p class="text-xs text-on-surface-variant mt-1">Espace applicatif prêt à l'emploi et synchronisé avec vos équipes.</p>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <a href="/" class="px-4 py-2 rounded-xl bg-surface-container-highest hover:bg-surface-variant text-xs font-bold text-on-surface transition">
            Retour Accueil
          </a>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="p-5 rounded-2xl bg-surface-container/40 border border-outline-variant/15 space-y-2">
          <div class="flex items-center gap-2 text-primary text-xs font-bold">
            <span class="material-symbols-outlined text-base">verified_user</span>
            <span>Accès Sécurisé</span>
          </div>
          <p class="text-xs text-on-surface-variant/90 leading-relaxed">Vos données sont protégées et isolées selon vos droits d'accès.</p>
        </div>

        <div class="p-5 rounded-2xl bg-surface-container/40 border border-outline-variant/15 space-y-2">
          <div class="flex items-center gap-2 text-emerald-400 text-xs font-bold">
            <span class="material-symbols-outlined text-base">sync</span>
            <span>Synchronisation Directe</span>
          </div>
          <p class="text-xs text-on-surface-variant/90 leading-relaxed">Les modifications sont synchronisées en continu avec vos collaborateurs.</p>
        </div>

        <div class="p-5 rounded-2xl bg-surface-container/40 border border-outline-variant/15 space-y-2">
          <div class="flex items-center gap-2 text-primary text-xs font-bold">
            <span class="material-symbols-outlined text-base">widgets</span>
            <span>Outils Intégrés</span>
          </div>
          <p class="text-xs text-on-surface-variant/90 leading-relaxed">Retrouvez toutes les actions de ce module dans la barre latérale.</p>
        </div>
      </div>
    </div>
  `;
}

export {
  renderShellToastContainer,
  renderShellConfirmModal,
} from "./client/shell-client-scripts.js";
export { getActiveUserProfile } from "./profiles.js";
