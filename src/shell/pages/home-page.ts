/**
 * @shell/pages — Shell Social & Workspace Home Page SSR
 */

import { escapeHtml } from "@mosaix/support";
import type { ThemeMode } from "@mosaix/contracts";
import type { SpaceProfile, UserProfile } from "../profiles.js";
import type { FeedPost } from "../feed-store.js";
import {
  renderPrimarySidebar,
  renderSecondarySidebar,
  renderMobileDrawer,
  renderMobileBottomNav,
  renderAuthButtons,
  renderUserSwitcherWidget,
  renderUserMenuDrawer,
  renderHeaderSearchAndDevControls,
  renderCommandPaletteModal,
  renderShellToastContainer,
  renderShellConfirmModal,
} from "../renderer.js";
import type { SsrAuthContext } from "../ssr-auth-context.js";
import { renderHeadBlock } from "../ssr-engine.js";
import { renderThemeStyleTag } from "../theme/theme-bridge.js";
import { getShellClientScripts } from "../client/shell-client-scripts.js";
import { renderThemeSwitch } from "../navigation/theme-switch.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";

export interface HomePageOptions {
  activeMode: ThemeMode;
  sharedStyles: string;
  currentUser: UserProfile;
  /** Space actif déjà résolu par le pipeline (objet) ou identifiant legacy. */
  currentSpace: SpaceProfile | string | null;
  /** Spaces accessibles au principal pour le sélecteur ; fournie par le pipeline. */
  availableSpaces?: readonly SpaceProfile[];
  feedPosts: FeedPost[];
  widgetsHtml: string;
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

export function renderHomePage(opts: HomePageOptions): string {
  const {
    activeMode,
    sharedStyles,
    currentUser,
    currentSpace,
    feedPosts,
    widgetsHtml,
    requestUrl,
  } = opts;
  const navbarAuth: SsrAuthContext = opts.auth ?? { kind: "anonymous" };
  const nav = opts.navProfile ?? currentUser;

  // La sidebar secondaire est `fixed` : le workspace réserve sa largeur via
  // une marge. Quand aucune sidebar n'est rendue (BAC sans contexte déclaré),
  // cette marge devenait une gouttière morte de 264 px. On ne la réserve donc
  // que si le rendu produit réellement une sidebar.
  const secondarySidebar = renderSecondarySidebar(
    nav,
    "shell_home",
    requestUrl || "/",
    currentSpace,
    opts.secondaryNav,
  );
  const secondarySidebarOffset = secondarySidebar.trim()
    ? "lg:ml-[336px]"
    : "lg:ml-[72px]";

  return `<!DOCTYPE html>
<html class="${activeMode === "dark" ? "dark" : ""}" lang="fr" data-theme-mode="${activeMode}">
<head>
<!-- Fragments de confiance internes : style compilé themes/*.json + CSS partagé renderer (jamais de données utilisateur brutes). -->
${renderHeadBlock("Midnight Pulse", activeMode, renderThemeStyleTag(activeMode), sharedStyles)}
  ${getShellClientScripts()}
  <script>
    (function() {
      try {
        const savedTheme = localStorage.getItem('mosaix_theme_mode');
        if (savedTheme) {
          document.documentElement.setAttribute('data-theme-mode', savedTheme);
          document.documentElement.classList.remove('dark');
          if (savedTheme === 'dark') document.documentElement.classList.add('dark');
        }
        if (localStorage.getItem('mosaix_secondary_sidebar_collapsed') === 'true') {
          document.documentElement.classList.add('sidebar-collapsed');
        }
      } catch (e) { /* stockage indisponible (navigation privée) : thème et sidebar SSR déjà rendus conservés */ }
    })();
  </script>
</head>
<body class="bg-background text-on-surface min-h-screen font-sans antialiased selection:bg-primary/30 selection:text-primary">

  <a href="#main-content" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[400] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-primary-solid focus:text-on-primary focus:font-bold focus:shadow-lg">Aller au contenu principal</a>

  <div class="flex min-h-screen">

    <!-- 1. PRIMARY SIDEBAR (RBAC FILTERED) -->
    ${renderPrimarySidebar(nav, "/", currentSpace, opts.primaryNav)}

    <!-- 2. SECONDARY CONTEXTUAL SIDEBAR (PERMISSION FILTERED) -->
    ${secondarySidebar}

    <!-- MOBILE NAVIGATION DRAWER -->
    ${renderMobileDrawer(nav, "/", activeMode, opts.primaryNav, opts.secondaryNav)}

    <!-- 3. MAIN CONTENT CONTAINER -->
    <div class="main-workspace flex-1 flex flex-col min-w-0 md:ml-[72px] ${secondarySidebarOffset}">
      
      <!-- TOP NAVIGATION BAR WITH USER SWITCHER (PRE-PRODUCTION GRADE) -->
      <header class="h-14 sticky top-0 z-40 bg-surface/85 backdrop-blur-2xl border-b border-white/[0.06] px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 select-none">
        
        <!-- Left Title / Context / Breadcrumb -->
        <div class="flex items-center gap-2 min-w-0 flex-1">
          <button onclick="toggleMobileDrawer()" class="md:hidden p-2 rounded-xl hover:bg-surface-variant/40 transition text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0" title="Menu Principal">
            <span class="material-symbols-outlined text-lg">menu</span>
          </button>

          <button onclick="toggleSecondarySidebar()" class="hidden lg:flex p-2 rounded-xl hover:bg-surface-variant/40 transition text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0" title="Masquer / Afficher le panneau latéral">
            <span class="material-symbols-outlined text-lg">view_sidebar</span>
          </button>

          <div class="flex flex-col min-w-0">
            <div class="flex items-center gap-2 text-[10px] text-on-surface-variant font-medium">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span class="font-bold text-emerald-400 uppercase tracking-wider">Cluster Pré-Production</span>
              <span class="text-outline-variant/40">·</span>
              <span class="truncate">Fédération MosaiX</span>
            </div>
            <h1 class="font-bold text-sm sm:text-base text-on-surface truncate">Flux Social & Espaces de Travail</h1>
          </div>
        </div>

        <!-- Right Controls & User Profile -->
        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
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

          <div class="hidden 2xl:block h-5 w-px bg-outline-variant/20"></div>

          <!-- USER SWITCHER WIDGET (authenticated/demo) or AUTH BUTTONS (anonymous) -->
          ${navbarAuth.kind === "anonymous" ? renderAuthButtons(requestUrl || "/") : renderUserSwitcherWidget(navbarAuth.profile, currentSpace)}
        </div>

      </header>

      <!-- MAIN SCROLLABLE DASHBOARD -->
      <main id="main-content" tabindex="-1" class="flex-1 p-4 sm:p-6 lg:p-8 w-full mx-auto grid grid-cols-1 xl:grid-cols-3 gap-6">

        <!-- LEFT & CENTER FEED COLUMNS (SPAN 2) -->
        <div class="xl:col-span-2 space-y-6">

          <!-- ACTIVE SPACE NOTICE -->
          ${
            currentSpace
              ? `
          <div class="glass-card rounded-2xl p-4 flex items-center justify-between border-l-4 border-l-secondary bg-surface-container-high/40 animate-fade-in">
            <div class="flex items-center gap-3">
              <span class="material-symbols-outlined text-secondary text-2xl">workspaces</span>
              <div>
                <p class="text-xs font-bold text-on-surface">Espace Actif : <span class="text-secondary">${escapeHtml(typeof currentSpace === "string" ? currentSpace : (currentSpace.name ?? currentSpace.id))}</span></p>
                <p class="text-[11px] text-on-surface-variant">Toutes les contributions et données sont restreintes au contexte de cet espace.</p>
              </div>
            </div>
            <button onclick="switchActiveSpace(null)" class="px-3 py-1.5 rounded-xl border border-outline-variant/30 hover:bg-surface-variant/40 text-xs font-bold text-on-surface transition cursor-pointer">
              Quitter l'espace
            </button>
          </div>
          `
              : ""
          }

          <!-- WELCOME ACTION-ORIENTED HERO BANNER -->
          <div class="glass-card rounded-3xl p-6 border border-primary/20 bg-gradient-to-br from-primary/10 via-surface-container-high/60 to-surface-container-high/30 shadow-xl space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary/15 border border-primary/25 text-[11px] font-semibold text-primary mb-2">
                  <span>✨ Espace de Travail Unifié</span>
                </div>
                <h2 class="text-xl sm:text-2xl font-black text-on-surface tracking-tight">
                  Bonjour, <span class="text-primary">${escapeHtml(currentUser.name)}</span> 👋
                </h2>
                <p class="text-xs text-on-surface-variant/90 mt-1 max-w-xl">
                  Accédez instantanément à vos applications, échangez avec vos collègues et gérez vos espaces de travail partagés.
                </p>
              </div>

              <div class="flex items-center gap-2">
                <button onclick="openCommandPalette()" class="px-4 py-2.5 rounded-2xl bg-surface-container hover:bg-surface-variant border border-outline-variant/30 text-xs font-bold text-on-surface flex items-center gap-2 transition cursor-pointer shadow-sm">
                  <span class="material-symbols-outlined text-sm text-primary">search</span>
                  <span>Recherche Rapide</span>
                  <kbd data-mosaix-shortcut="command" class="text-[10px] px-1.5 py-0.5 rounded bg-surface-container font-mono text-on-surface">Ctrl+K</kbd>
                </button>
              </div>
            </div>

            <!-- Quick Action Shortcut Cards -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <a href="/spaces" class="p-3.5 rounded-2xl bg-surface-container/50 hover:bg-surface-container border border-outline-variant/15 hover:border-emerald-500/40 transition group cursor-pointer flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-transform">
                  <span class="material-symbols-outlined text-xl">workspaces</span>
                </div>
                <div class="min-w-0">
                  <h3 class="text-xs font-bold text-on-surface group-hover:text-emerald-400 transition-colors">Espaces & Équipes</h3>
                  <p class="text-[10px] text-on-surface-variant truncate">Gérer vos contextes</p>
                </div>
              </a>

              <a href="/portfolio" class="p-3.5 rounded-2xl bg-surface-container/50 hover:bg-surface-container border border-outline-variant/15 hover:border-primary/40 transition group cursor-pointer flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary group-hover:scale-105 transition-transform">
                  <span class="material-symbols-outlined text-xl">grid_view</span>
                </div>
                <div class="min-w-0">
                  <h3 class="text-xs font-bold text-on-surface group-hover:text-primary transition-colors">Vos Applications</h3>
                  <p class="text-[10px] text-on-surface-variant truncate">Boutique, Galerie, Agenda</p>
                </div>
              </a>

              <button onclick="const c = document.getElementById('composer-text'); if(c){ c.focus(); window.scrollTo({top: 250, behavior: 'smooth'}); }" class="p-3.5 rounded-2xl bg-surface-container/50 hover:bg-surface-container border border-outline-variant/15 hover:border-primary/40 transition group cursor-pointer flex items-center gap-3 text-left">
                <div class="w-10 h-10 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary-hover group-hover:scale-105 transition-transform">
                  <span class="material-symbols-outlined text-xl">edit_square</span>
                </div>
                <div class="min-w-0">
                  <h3 class="text-xs font-bold text-on-surface group-hover:text-primary-hover transition-colors">Publier un message</h3>
                  <p class="text-[10px] text-on-surface-variant truncate">Échanger avec le réseau</p>
                </div>
              </button>
            </div>
          </div>

          <!-- REAL-TIME SOLARA FEED COMPOSER -->
          <div class="glass-card rounded-2xl p-5 space-y-4 border border-outline-variant/20 shadow-xl bg-surface-container-high/30">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center text-lg font-bold text-primary">
                ${currentUser.avatar}
              </div>
              <div class="flex-1">
                <h2 class="font-bold text-sm text-on-surface flex items-center gap-2" id="shell-composer-title">
                  <span>Partager une mise à jour ou annonce</span>
                </h2>
                <p class="text-[11px] text-on-surface-variant">Publiez une information visible par l'ensemble de votre communauté</p>
              </div>
            </div>

            <div class="relative">
              <textarea id="composer-text" rows="3" aria-labelledby="shell-composer-title" placeholder="Exprimez-vous ou partagez une ressource..." class="w-full bg-surface-container-low/60 border border-outline-variant/30 rounded-xl p-3 text-xs text-on-surface focus:outline-none focus:border-primary transition resize-none placeholder:text-on-surface-variant/50"></textarea>
            </div>

            <!-- Pièce jointe du composer (même patron que le composer Solara :
                 upload immédiat, aperçu, mediaUrls joint à la publication). -->
            <div id="composer-attachment" hidden class="items-center gap-3 rounded-xl border border-outline-variant/20 bg-surface-container-low/60 px-3 py-2">
              <img id="composer-attachment-img" alt="Pièce jointe" class="w-12 h-12 rounded-lg object-cover border border-outline-variant/15 shrink-0" onerror="this.style.display='none'" />
              <span id="composer-attachment-name" class="text-[11px] text-on-surface-variant truncate"></span>
              <span id="composer-attachment-error" role="status" class="text-[11px] text-error"></span>
              <button type="button" id="composer-attachment-remove" aria-label="Retirer la pièce jointe" class="ml-auto p-1.5 rounded-lg hover:bg-surface-container-high transition shrink-0 cursor-pointer">
                <span class="material-symbols-outlined text-sm" aria-hidden="true">close</span>
              </button>
            </div>
            <input type="file" id="composer-file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,application/pdf" class="hidden" aria-label="Joindre un média à la publication" />

            <div class="flex items-center justify-between pt-1">
              <div class="flex items-center gap-2 text-on-surface-variant text-xs">
                <button type="button" id="composer-media-btn" class="p-2 rounded-lg hover:bg-surface-variant/40 transition flex items-center gap-1.5 cursor-pointer" title="Joindre un média" aria-label="Joindre un média">
                  <span class="material-symbols-outlined text-base">image</span>
                  <span class="text-[11px] hidden sm:inline">Média</span>
                </button>
                <button type="button" disabled aria-disabled="true" title="Bientôt disponible" class="p-2 rounded-lg transition flex items-center gap-1.5 cursor-not-allowed opacity-50">
                  <span class="material-symbols-outlined text-base text-primary-hover">how_to_vote</span>
                  <span class="text-[11px] hidden sm:inline">Sondage</span>
                </button>
                <button type="button" id="composer-message-btn" onclick="const c = document.getElementById('composer-text'); if (c) { c.focus(); c.scrollIntoView({ behavior: 'smooth', block: 'center' }); }" class="p-2 rounded-lg hover:bg-surface-variant/40 transition flex items-center gap-1.5 cursor-pointer" title="Rédiger un message">
                  <span class="material-symbols-outlined text-base text-emerald-400">chat_bubble</span>
                  <span class="text-[11px] hidden sm:inline">Message</span>
                </button>
              </div>

              <button onclick="publishPost()" class="px-5 py-2 rounded-xl bg-primary-container hover:bg-primary-container/90 text-on-primary-container font-bold text-xs flex items-center gap-2 transition shadow-lg shadow-primary/20 cursor-pointer">
                <span class="material-symbols-outlined text-sm">send</span>
                <span id="publish-btn-text">Publier</span>
              </button>
            </div>
          </div>

          <!-- ACTIVE EXPERIENCE CONTRACTS WIDGETS -->
          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="material-symbols-outlined text-primary text-base">dashboard_customize</span>
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-on-surface-variant">Widgets & Blocs Pratiques</h3>
              </div>
              <span class="text-[10px] text-on-surface-variant font-medium">Accès rapide</span>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              ${widgetsHtml}
            </div>
          </div>

          <!-- FEED STREAM : lecture seule. Aucun contrôle factice (like/commentaire/
               partage n'existent pas sur cette page) : chaque carte lie au fil Solara. -->
          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-on-surface-variant">Fil récent</h3>
              <a href="/solara" id="home-feed-view-all"${feedPosts.length ? "" : " hidden"} class="text-[11px] font-bold text-primary hover:underline">Voir tout le fil</a>
            </div>
            <div class="space-y-4" id="feed-stream-container" data-author-name="${escapeHtml(currentUser.name)}">
            ${feedPosts.length
              ? feedPosts
                  .slice(0, 5)
                  .map(
                    (post) => `
              <article class="glass-card rounded-2xl p-5 space-y-4 border border-outline-variant/15 hover:border-outline-variant/30 transition shadow-md bg-surface-container-high/20" id="${escapeHtml(post.id)}" data-home-feed-post>
                <div class="flex items-start justify-between">
                  <div class="flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl bg-surface-variant/50 border border-outline-variant/30 flex items-center justify-center text-lg">
                      ${escapeHtml(post.authorAvatar)}
                    </div>
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="font-bold text-xs text-on-surface">${escapeHtml(post.author)}</span>
                        <span class="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-surface-variant/60 text-on-surface-variant">${escapeHtml(post.authorRole)}</span>
                      </div>
                      <span class="text-[10px] text-on-surface-variant">${escapeHtml(post.timestamp)} &bull; Source : <strong class="text-secondary font-medium">${escapeHtml(post.bacSource)}</strong></span>
                    </div>
                  </div>
                </div>

                <div class="text-xs text-on-surface leading-relaxed whitespace-pre-line pl-1">
                  ${escapeHtml(post.content.length > 280 ? post.content.slice(0, 280).trimEnd() + "…" : post.content)}
                </div>

                <div class="pt-2 border-t border-outline-variant/10">
                  <a href="/solara" class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant hover:text-primary transition">
                    <span class="material-symbols-outlined text-sm">open_in_new</span>
                    Voir sur Solara
                  </a>
                </div>
              </article>
            `,
                  )
                  .join("")
              : `
            <div class="glass-card rounded-2xl p-5 border border-outline-variant/15 bg-surface-container-high/20 text-center space-y-1" id="home-feed-empty">
              <p class="text-xs font-semibold text-on-surface">Aucun message pour le moment — publiez le premier</p>
              <p class="text-[11px] text-on-surface-variant">Les publications récentes du fil Solara apparaîtront ici.</p>
            </div>`}
            </div>
          </div>

        </div>

        <!-- RIGHT SIDEBAR (TRENDS, QUICK APPS, RECENT UPDATES) -->
        <aside class="space-y-6">

          <!-- QUICK APPS LAUNCHPAD -->
          <div class="glass-card rounded-2xl p-5 space-y-4 border border-outline-variant/20 bg-surface-container-high/30">
            <div class="flex items-center justify-between">
              <h3 class="font-bold text-xs text-on-surface flex items-center gap-2">
                <span class="material-symbols-outlined text-primary text-base">apps</span>
                Vos Outils Principaux
              </h3>
              <a href="/spaces" class="text-[10px] font-bold text-tertiary hover:underline">Voir tout</a>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <a href="/commerce" class="p-2.5 rounded-xl bg-surface-container/60 hover:bg-surface-container border border-outline-variant/15 transition flex flex-col gap-1 text-left group">
                <span class="text-lg">🛍️</span>
                <span class="font-bold text-xs text-on-surface group-hover:text-primary transition-colors">Boutique</span>
                <span class="text-[9px] text-on-surface-variant">Produits & Vente</span>
              </a>

              <a href="/portfolio" class="p-2.5 rounded-xl bg-surface-container/60 hover:bg-surface-container border border-outline-variant/15 transition flex flex-col gap-1 text-left group">
                <span class="text-lg">🎨</span>
                <span class="font-bold text-xs text-on-surface group-hover:text-primary transition-colors">Portfolio</span>
                <span class="text-[9px] text-on-surface-variant">Galerie & Vitrine</span>
              </a>

              <a href="/beam" class="p-2.5 rounded-xl bg-surface-container/60 hover:bg-surface-container border border-outline-variant/15 transition flex flex-col gap-1 text-left group">
                <span class="text-lg">💬</span>
                <span class="font-bold text-xs text-on-surface group-hover:text-primary transition-colors">Messagerie</span>
                <span class="text-[9px] text-on-surface-variant">Salons & Direct</span>
              </a>

              <a href="/booking" class="p-2.5 rounded-xl bg-surface-container/60 hover:bg-surface-container border border-outline-variant/15 transition flex flex-col gap-1 text-left group">
                <span class="text-lg">📅</span>
                <span class="font-bold text-xs text-on-surface group-hover:text-primary transition-colors">Agenda</span>
                <span class="text-[9px] text-on-surface-variant">Prise de RDV</span>
              </a>
            </div>
          </div>

          <!-- TRENDING TOPICS -->
          <div class="glass-card rounded-2xl p-5 space-y-3 border border-outline-variant/20 bg-surface-container-high/30">
            <h3 class="font-bold text-xs text-on-surface flex items-center gap-2">
              <span class="material-symbols-outlined text-primary text-base">trending_up</span>
              Actualités & Débats
            </h3>

            <div class="space-y-2.5">
              <a href="/search?q=ImperiaVote" class="flex items-start justify-between group hover:bg-surface-variant/20 p-2 -mx-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <div class="flex flex-col gap-0.5">
                  <span class="text-[10px] font-bold text-on-surface-variant uppercase tracking-wider flex items-center gap-1">
                    <span class="w-1.5 h-1.5 rounded-full bg-primary-solid animate-pulse"></span> Gouvernance
                  </span>
                  <span class="font-semibold text-xs text-on-surface group-hover:text-primary transition-colors">#ImperiaVote</span>
                  <span class="text-[10px] text-on-surface-variant">Recherche #ImperiaVote</span>
                </div>
                <span class="material-symbols-outlined text-on-surface-variant/50 text-sm group-hover:text-primary transition-colors">arrow_outward</span>
              </a>

              <a href="/search?q=Solara" class="flex items-start justify-between group hover:bg-surface-variant/20 p-2 -mx-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <div class="flex flex-col gap-0.5">
                  <span class="text-[10px] font-bold text-on-surface-variant uppercase tracking-wider flex items-center gap-1">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Réseau
                  </span>
                  <span class="font-semibold text-xs text-on-surface group-hover:text-primary transition-colors">Solara ECHoS</span>
                  <span class="text-[10px] text-on-surface-variant">Recherche Solara</span>
                </div>
                <span class="material-symbols-outlined text-on-surface-variant/50 text-sm group-hover:text-primary transition-colors">arrow_outward</span>
              </a>
            </div>
          </div>

        </aside>

      </main>

    </div>
  </div>

  ${renderMobileBottomNav("/", nav, currentSpace, opts.primaryNav)}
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

    // --- Composer home : média (même patron que apps/solara composer.ts) ---
    // Upload immédiat vers POST /api/solara/media/upload, aperçu inline,
    // mediaUrls joint au POST /api/solara/posts ; un asset orphelin (retrait
    // ou échec de publication) est supprimé (DELETE /api/solara/media/{id}),
    // avec file durable rejouée au prochain chargement en cas d'échec.
    var homeAttachedMedia = null;
    var homeMediaUploading = false;
    var HOME_PENDING_DELETES_KEY = 'solara-pending-media-deletes';
    function homeReadPendingDeletes() {
      try {
        var raw = window.localStorage.getItem(HOME_PENDING_DELETES_KEY);
        var parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) { return []; }
    }
    function homeWritePendingDeletes(list) {
      try { window.localStorage.setItem(HOME_PENDING_DELETES_KEY, JSON.stringify(list.slice(-20))); } catch (e) { /* stockage indisponible */ }
    }
    function homeQueuePendingDelete(assetId) {
      var list = homeReadPendingDeletes();
      if (list.indexOf(assetId) === -1) { list.push(assetId); homeWritePendingDeletes(list); }
    }
    function homeDrainPendingDeletes() {
      var remaining = [];
      var chain = Promise.resolve();
      homeReadPendingDeletes().forEach(function (assetId) {
        chain = chain.then(function () {
          return fetch('/api/solara/media/' + encodeURIComponent(assetId), { method: 'DELETE' })
            .then(function (r) { if (!r.ok) remaining.push(assetId); })
            .catch(function () { remaining.push(assetId); });
        });
      });
      chain.then(function () { homeWritePendingDeletes(remaining); });
    }
    function homeDeleteAttachment(assetId, notify) {
      fetch('/api/solara/media/' + encodeURIComponent(assetId), { method: 'DELETE' })
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); })
        .catch(function () {
          homeQueuePendingDelete(assetId);
          if (notify) showToast('Suppression du média échouée : nouvel essai automatique prévu.', 'error');
        });
    }
    function homeShowAttachmentBox() {
      var box = document.getElementById('composer-attachment');
      if (box) { box.hidden = false; box.classList.add('flex'); }
    }
    function homeClearAttachment(deleteAsset, notifyDelete) {
      var asset = homeAttachedMedia;
      homeAttachedMedia = null;
      var box = document.getElementById('composer-attachment');
      if (box) { box.classList.remove('flex'); box.hidden = true; }
      var img = document.getElementById('composer-attachment-img');
      if (img) { img.removeAttribute('src'); img.style.display = ''; }
      var nameEl = document.getElementById('composer-attachment-name');
      if (nameEl) nameEl.textContent = '';
      var errEl = document.getElementById('composer-attachment-error');
      if (errEl) errEl.textContent = '';
      var fileInput = document.getElementById('composer-file');
      if (fileInput) fileInput.value = '';
      if (deleteAsset && asset) homeDeleteAttachment(asset.assetId, notifyDelete);
    }
    var homeMediaBtn = document.getElementById('composer-media-btn');
    var homeFileInput = document.getElementById('composer-file');
    if (homeMediaBtn && homeFileInput) {
      homeMediaBtn.addEventListener('click', function () { homeFileInput.click(); });
    }
    var homeRemoveBtn = document.getElementById('composer-attachment-remove');
    if (homeRemoveBtn) {
      homeRemoveBtn.addEventListener('click', function () { homeClearAttachment(true, true); });
    }
    if (homeFileInput) {
      homeFileInput.addEventListener('change', function () {
        var file = homeFileInput.files && homeFileInput.files[0];
        if (!file || homeMediaUploading) return;
        homeMediaUploading = true;
        var errEl = document.getElementById('composer-attachment-error');
        if (errEl) errEl.textContent = '';
        var form = new FormData();
        form.append('file', file);
        fetch('/api/solara/media/upload', { method: 'POST', body: form })
          .then(function (r) {
            if (!r.ok) { var e = new Error('http'); e.status = r.status; throw e; }
            return r.json();
          })
          .then(function (data) {
            var url = data.urls && (data.urls.gallery || data.urls.original);
            if (!data.assetId || !url) throw new Error('bad asset');
            homeAttachedMedia = { assetId: data.assetId, url: url };
            var img = document.getElementById('composer-attachment-img');
            if (img) { img.src = url; img.style.display = ''; }
            var nameEl = document.getElementById('composer-attachment-name');
            if (nameEl) nameEl.textContent = file.name;
            homeShowAttachmentBox();
          })
          .catch(function () {
            homeAttachedMedia = null;
            var img = document.getElementById('composer-attachment-img');
            if (img) img.style.display = 'none';
            var nameEl = document.getElementById('composer-attachment-name');
            if (nameEl) nameEl.textContent = '';
            if (errEl) errEl.textContent = "Échec de l'envoi du média, réessayez.";
            homeShowAttachmentBox();
            showToast("Échec de l'envoi du média, réessayez.", 'error');
          })
          .then(function () {
            homeMediaUploading = false;
            homeFileInput.value = '';
          });
      });
    }
    homeDrainPendingDeletes();

    // --- Fil récent (lecture seule, B-07) ---
    // Le pipeline ne fournit aujourd'hui aucune publication (feedPosts: []),
    // le fil est donc complété côté client via GET /api/solara/feed (même
    // source que la page /solara). Cartes construites en textContent : aucun
    // HTML injecté depuis les données. Aucun bouton factice : lien /solara.
    function homeFormatFeedDate(value) {
      try {
        return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
      } catch (e) { return ''; }
    }
    function homeExcerpt(text) {
      var t = String(text || '');
      return t.length > 280 ? t.slice(0, 280).trimEnd() + '…' : t;
    }
    function homeBuildFeedCard(author, content, createdAt) {
      var card = document.createElement('article');
      card.className = 'glass-card rounded-2xl p-5 space-y-3 border border-outline-variant/15 shadow-md bg-surface-container-high/20';
      card.setAttribute('data-home-feed-post', '');
      var nameEl = document.createElement('p');
      nameEl.className = 'text-xs font-bold text-on-surface';
      nameEl.textContent = author;
      var metaEl = document.createElement('p');
      metaEl.className = 'text-[10px] text-on-surface-variant';
      metaEl.textContent = homeFormatFeedDate(createdAt);
      var bodyEl = document.createElement('p');
      bodyEl.className = 'text-xs text-on-surface leading-relaxed whitespace-pre-line';
      bodyEl.textContent = homeExcerpt(content);
      var footerEl = document.createElement('div');
      footerEl.className = 'pt-2 border-t border-outline-variant/10';
      var linkEl = document.createElement('a');
      linkEl.href = '/solara';
      linkEl.className = 'inline-flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant hover:text-primary transition';
      linkEl.textContent = 'Voir sur Solara';
      footerEl.appendChild(linkEl);
      card.appendChild(nameEl);
      card.appendChild(metaEl);
      card.appendChild(bodyEl);
      card.appendChild(footerEl);
      return card;
    }
    function homeRemoveEmptyState() {
      var empty = document.getElementById('home-feed-empty');
      if (empty) empty.remove();
      var viewAll = document.getElementById('home-feed-view-all');
      if (viewAll) viewAll.hidden = false;
    }
    function prependHomeFeedCard(post, fallbackContent) {
      var stream = document.getElementById('feed-stream-container');
      if (!stream) return;
      var author = stream.dataset.authorName || 'Vous';
      var content = (post && post.content) || fallbackContent;
      var created = (post && post.createdAt) || new Date().toISOString();
      var card = homeBuildFeedCard(author, content, created);
      homeRemoveEmptyState();
      if (stream.firstChild) stream.insertBefore(card, stream.firstChild);
      else stream.appendChild(card);
    }
    function loadHomeFeed() {
      var stream = document.getElementById('feed-stream-container');
      // Des publications SSR ont déjà été fournies : ne pas recharger.
      if (!stream || stream.querySelector('[data-home-feed-post]')) return;
      fetch('/api/solara/feed?mode=chronological&limit=5&sponsored=false')
        .then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.json();
        })
        .then(function (data) {
          var posts = data && Array.isArray(data.posts) ? data.posts : [];
          if (!posts.length) return; // État vide SSR conservé, rien à inventer.
          posts.slice(0, 5).forEach(function (post) {
            var author = post.authorName || post.author || 'Publication Solara';
            var card = homeBuildFeedCard(author, post.content || '', post.createdAt);
            var empty = document.getElementById('home-feed-empty');
            if (empty) stream.insertBefore(card, empty);
            else stream.appendChild(card);
          });
          homeRemoveEmptyState();
        })
        .catch(function () { /* État vide SSR conservé en cas d'échec réseau/autorisation. */ });
    }
    loadHomeFeed();

    async function publishPost() {
      const input = document.getElementById('composer-text');
      if (!input || !input.value.trim()) {
        showToast('Veuillez saisir un message pour publier.', 'warning');
        return;
      }
      const content = input.value.trim();
      try {
        const payload = { content: content, targetType: 'feed', targetId: 'global' };
        if (homeAttachedMedia) payload.mediaUrls = [homeAttachedMedia.url];
        const res = await fetch('/api/solara/posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          // Échec après upload : nettoyer l'asset orphelin (patron Solara).
          homeClearAttachment(true);
          showToast('Impossible de publier le message.', 'error');
          return;
        }
        const post = await res.json().catch(function () { return null; });
        input.value = '';
        // Asset désormais référencé par le post : ne pas supprimer.
        homeClearAttachment(false);
        // Insertion immédiate en tête du fil récent (sans rechargement).
        prependHomeFeedCard(post && post.id ? post : null, content);
        showToast('Publication partagée avec succès !', 'success');
      } catch (e) {
        homeClearAttachment(true);
        showToast('Erreur réseau lors de la publication.', 'error');
      }
    }
  </script>
</body>
</html>`;
}
