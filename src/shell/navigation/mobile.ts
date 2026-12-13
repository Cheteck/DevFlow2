/**
 * @shell/navigation/mobile — Présentation et cycle de vie du panneau mobile (D06).
 *
 * Responsabilité unique : produire le balisage du tiroir canonique (ADR-0022)
 * et le script client qui branche LE contrôleur LIFO partagé sur ce balisage.
 * Aucune route, permission, autorisation ni état actif n'est calculé ici :
 * tout vient du ViewModel de navigation (D01-D05).
 *
 * Le contrôleur et son adaptateur DOM sont sérialisés via `toString()` :
 * le navigateur exécute exactement le même code que les tests unitaires du
 * socle, sans dupliquer la machine à états dans une chaîne de script.
 */

import { escapeHtml } from "@mosaix/support";
import { attachOverlayDomBindings } from "./overlays-dom.js";
import { createOverlayController } from "./overlays.js";
import { renderSheet } from "./primitives.js";
import { renderThemeSwitch } from "./theme-switch.js";

/** Identifiants canoniques des panneaux mobiles (un seul tiroir, ADR-0022). */
export const MOBILE_PANEL_IDS = {
  drawer: "mobile-drawer",
  create: "mobile-create-sheet",
  notifications: "mobile-notifications-sheet",
  palette: "mosaix-cmd-palette",
} as const;

import { ijidealsLightOverlay, ijidealsDarkOverlay } from '@ijideals/ui/themes';

export type MobilePanelId = (typeof MOBILE_PANEL_IDS)[keyof typeof MOBILE_PANEL_IDS];

export interface MobileNavItem {
  id: string;
  label: string;
  href: string;
  icon?: string;
  /** Vient du ViewModel ; jamais d'un `startsWith` local (D04). */
  active: boolean;
  /** Sous-menu : profondeur maximale 1 (R5). */
  children?: readonly MobileNavItem[];
}

export interface MobileNavGroup {
  id: string;
  label: string;
  items: readonly MobileNavItem[];
}

export interface MobileDrawerPanelOptions {
  groups: readonly MobileNavGroup[];
  /** Identifiant du titre, utilisé par `aria-labelledby`. */
  titleId?: string;
  /** Libellé du bouton de fermeture, distinct par panneau (A7). */
  closeLabel?: string;
  /** Contenu historique (pages sans ViewModel) : injecté dans `<nav>`. */
  rawHtml?: string;
  /** Mode de thème courant, pour l'état `aria-checked` du radiogroup. */
  activeMode?: string;
}

function iconMarkup(icon?: string): string {
  return icon
    ? `<span class="material-symbols-outlined mx-nav-icon" aria-hidden="true">${escapeHtml(icon)}</span>`
    : "";
}

function renderLeaf(item: MobileNavItem): string {
  return `<a href="${escapeHtml(item.href)}" class="mx-nav-hit mx-nav-link${item.active ? " is-active" : ""}"${item.active ? ' aria-current="page"' : ""} data-mx-nav-id="${escapeHtml(item.id)}">${iconMarkup(item.icon)}<span class="mx-nav-label">${escapeHtml(item.label)}</span></a>`;
}

function renderWithSubmenu(item: MobileNavItem): string {
  const panelId = `mx-submenu-${item.id}`;
  const children = (item.children ?? [])
    .map((child) => `<li>${renderLeaf(child)}</li>`)
    .join("");
  return `<li class="mx-nav-item">
    <button type="button" class="mx-nav-hit mx-nav-link mx-nav-parent" data-mx-submenu-toggle aria-expanded="false" aria-controls="${escapeHtml(panelId)}"${item.active ? ' aria-current="page"' : ""} aria-label="${escapeHtml(`Ouvrir le sous-menu ${item.label}`)}">
      ${iconMarkup(item.icon)}<span class="mx-nav-label">${escapeHtml(item.label)}</span>
      <span class="material-symbols-outlined mx-nav-chevron" aria-hidden="true">expand_more</span>
    </button>
    <ul id="${escapeHtml(panelId)}" class="mx-nav-submenu" hidden>
      <li><button type="button" class="mx-nav-hit mx-nav-back" data-mx-submenu-back aria-label="${escapeHtml(`Retour à ${item.label}`)}"><span class="material-symbols-outlined" aria-hidden="true">arrow_back</span><span>Retour</span></button></li>
      ${children}
    </ul>
  </li>`;
}

/**
 * Tiroir canonique : un seul `#mobile-drawer` par page, `role="dialog"`,
 * `aria-modal`, titre relié, fond `inert` et scroll verrouillé par le contrôleur.
 */
export function renderMobileDrawerPanel(options: MobileDrawerPanelOptions): string {
  const { groups, titleId = "mobile-drawer-title", closeLabel = "Fermer le menu de navigation", rawHtml = "", activeMode = "system" } = options;
  const sections = groups
    .filter((group) => group.items.length > 0)
    .map(
      (group) => `<section class="mx-nav-section" aria-labelledby="mx-nav-${escapeHtml(group.id)}-title">
        <h3 id="mx-nav-${escapeHtml(group.id)}-title" class="mx-nav-section-title">${escapeHtml(group.label)}</h3>
        <ul class="mx-nav-list">
          ${group.items
            .map((item) => (item.children?.length ? renderWithSubmenu(item) : `<li class="mx-nav-item">${renderLeaf(item)}</li>`))
            .join("")}
        </ul>
      </section>`,
    )
    .join("");

  const content = `
    <header class="mx-nav-header">
      <div class="flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined text-primary mx-nav-icon" aria-hidden="true">grid_view</span>
        <h2 id="${escapeHtml(titleId)}" class="mx-nav-heading">Menu principal</h2>
      </div>
      <button type="button" class="mx-nav-hit mx-nav-close" data-overlay-close aria-label="${escapeHtml(closeLabel)}" title="${escapeHtml(closeLabel)}">
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </header>
    <nav aria-label="Navigation mobile" class="mx-nav-scroll no-scrollbar">
      ${sections}
      ${rawHtml}
    </nav>
    <footer class="mx-nav-footer">
      <p id="mx-nav-theme-label" class="mx-nav-section-title">Mode d'affichage</p>
      ${renderThemeSwitch({
        activeMode,
        variant: "full",
        labelledBy: "mx-nav-theme-label",
        block: true,
        touchTarget: true,
      })}
    </footer>`;

  // LeWrapper conserve l'ID canonique : le garde-fou ADR-0022 compte une seule
  // occurrence de `id="mobile-drawer"` et un seul `toggleMobileDrawer` global.
  return `<div id="${MOBILE_PANEL_IDS.drawer}" class="mx-nav-backdrop fixed inset-0 z-[100] hidden" data-overlay-backdrop aria-hidden="false">
    ${renderSheet({
      id: "mobile-drawer-panel",
      label: "Menu de navigation mobile",
      triggerId: "mobile-drawer-trigger",
      className: "mx-nav-sheet",
      content,
    })}
  </div>`;
}

/**
 * CSS structurelle, versionnée et servie localement : indépendante du CDN
 * Tailwind (D11), elle garantit cibles 44 px, safe areas, absence de
 * débordement horizontal, focus visible et mouvement réduit.
 * Les valeurs de couleur proviennent maintenant des tokens @ijideals/ui
 * via tokensToCssVars(), avec des fallbacks conservés pour la compatibilité.
 */
import { tokensToCssVars, baseTokens, mergeTokens, type DesignTokens } from '@ijideals/ui/tokens';

export function renderMobileNavStyles(mode: 'light' | 'dark' | 'system' = 'system'): string {
  // Génération des CSS vars à partir des tokens iJideals selon le mode
  const modeOverlay = mode === 'dark' ? ijidealsDarkOverlay : ijidealsLightOverlay;
  const fullTokens = mergeTokens(baseTokens, modeOverlay) as DesignTokens;
  const modeCss = tokensToCssVars(fullTokens);

   return `<style data-mx-mobile-nav>
 /* Application des tokens @ijideals/ui via CSS vars --ui-... */
 ${modeCss}
 /* Zones tactiles >= 44x44 (critaire projet, plus strict que WCAG 2.2 AA 2.5.8). */
 .mx-nav-hit { min-height:44px; min-width:44px; }
.mx-nav-backdrop { display:none; align-items:flex-end; justify-content:center; overflow-x:hidden; }
.mx-nav-backdrop.is-open { display:flex; }
.mx-nav-sheet {
  width:100%; max-width:28rem; max-width:min(28rem, 100vw);
  max-height:min(85vh, 44rem); box-sizing:border-box;
  padding:1rem;
  padding-bottom:calc(1rem + env(safe-area-inset-bottom, 0px));
  padding-left:max(1rem, env(safe-area-inset-left, 0px));
  padding-right:max(1rem, env(safe-area-inset-right, 0px));
  overflow-y:auto; overscroll-behavior:contain; overflow-x:hidden;
  border-radius:1.5rem 1.5rem 0 0;
  background:var(--color-surface-container-high, #1b1b1f);
  color:var(--color-on-surface, #f5f5f5);
  box-shadow:0 -12px 40px rgba(0,0,0,.35);
  display:flex; flex-direction:column; gap:.75rem;
}
.mx-nav-header, .mx-nav-footer { flex:0 0 auto; }
.mx-nav-header { display:flex; align-items:center; justify-content:space-between; gap:.75rem; border-bottom:1px solid var(--color-outline-variant, #49464f); padding-bottom:.5rem; }
.mx-nav-heading { font-size:1rem; font-weight:700; margin:0; }
.mx-nav-icon { color:var(--color-primary, #c9a4ff); font-size:1.25rem; }
.mx-nav-close, .mx-nav-back, .mx-nav-link {
  display:flex; align-items:center; gap:.75rem; width:100%;
  padding:.625rem .75rem; border-radius:.75rem; border:1px solid transparent;
  background:transparent; color:inherit; font:inherit; font-size:.875rem;
  text-align:left; text-decoration:none; cursor:pointer; box-sizing:border-box;
}
.mx-nav-link.is-active, .mx-nav-link[aria-current="page"] {
  background:var(--color-primary-container, rgba(201,164,255,.14));
  color:var(--color-primary, #c9a4ff); border-color:var(--color-primary, #c9a4ff);
}
.mx-nav-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mx-nav-chevron { margin-left:auto; font-size:1.125rem; }
.mx-nav-scroll { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; overflow-x:hidden; }
.mx-nav-section + .mx-nav-section { margin-top:1rem; }
.mx-nav-section-title { font-size:.75rem; font-weight:700; text-transform:uppercase; letter-spacing:.06em; color:var(--color-on-surface-variant, #cbc4d3); margin:0 0 .5rem; }
.mx-nav-list, .mx-nav-submenu { list-style:none; margin:0; padding:0; max-width:100%; }
.mx-nav-list > .mx-nav-item + .mx-nav-item { margin-top:.25rem; }
.mx-nav-submenu { margin:.25rem 0 .5rem 1rem; border-left:1px solid var(--color-outline-variant, #49464f); padding-left:.5rem; }
.mx-nav-submenu[hidden] { display:none !important; }
/* Focus visible : anneau 2 px, décalage 2 px, contraste >= 3:1. */
.mx-nav-hit:focus-visible { outline:2px solid var(--color-primary, #c9a4ff); outline-offset:2px; }
/* 2.4.11 : l'élément focalisé n'est pas masqué par la barre inférieure. */
.mx-nav-hit { scroll-margin-bottom:5rem; }
/* Barre inférieure : safe areas, pas de dérive horizontale (max-width 100vw).
   En grille 5 colonnes, chaque cible remplit sa colonne (w-full côté renderer). */
.mx-nav-bottom-hit { min-width:56px; }
.mx-nav-bottom-label { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mobile-bottom-nav {
  --mobile-nav-bg: var(--color-surface-container-lowest, #ffffff);
  --mobile-nav-border: var(--color-outline-variant, #c7c4d8);
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  height: calc(68px + env(safe-area-inset-bottom, 0px));
  padding-left:env(safe-area-inset-left, 0px);
  padding-right:env(safe-area-inset-right, 0px);
  padding-bottom:env(safe-area-inset-bottom, 0px);
  background: transparent;
  border: 0;
  max-width: 100vw;
  overflow: visible;
}
/* Encoche liquide inspiree de la maquette IAM : la pastille flotte au-dessus
   de la barre, le SVG decoupe une encoche concave sous l'item actif. */
.mobile-nav-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 0;
  filter: drop-shadow(0 -8px 18px rgba(27, 27, 36, 0.14));
}
html.dark .mobile-nav-svg,
[data-theme-mode="dark"] .mobile-nav-svg,
[data-resolved-mode="dark"] .mobile-nav-svg {
  filter: drop-shadow(0 -8px 20px rgba(0, 0, 0, 0.5));
}
.mobile-nav-pill {
  position: absolute;
  top: -22px;
  left: 0;
  width: 48px;
  height: 48px;
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  z-index: 20;
  pointer-events: none;
  background: radial-gradient(circle at 30% 20%, #8b83ff 0%, #4f46e5 45%, #3525cd 100%);
  box-shadow: 0 12px 24px -6px rgba(53, 37, 205, 0.55),
    0 0 0 1px rgba(255, 255, 255, 0.12) inset,
    0 1px 0 rgba(255, 255, 255, 0.4) inset;
  will-change: transform;
}
.mobile-nav-pill::after {
  content: "";
  position: absolute;
  inset: -6px;
  border-radius: inherit;
  z-index: -1;
  background: radial-gradient(circle, rgba(79, 70, 229, 0.3), transparent 70%);
  filter: blur(6px);
}
.mobile-nav-pill .material-symbols-outlined {
  font-size: 24px;
}
/* Cibles de la barre : reprise exacte des micro-interactions de la maquette. */
.mobile-nav-item {
  -webkit-tap-highlight-color: transparent;
  transition: color 150ms ease-out, transform 200ms cubic-bezier(0.2, 0, 0, 1);
}
.mobile-nav-item:active {
  transform: scale(0.9);
}
.mobile-nav-item[aria-current="page"] .mobile-nav-label {
  letter-spacing: 0.2px;
}
.pill-pop {
  animation: pillPop 480ms cubic-bezier(0.2, 0, 0, 1);
}
@keyframes pillPop {
  0% { transform: scale(0.6) rotate(-12deg); opacity: 0.3; }
  60% { transform: scale(1.14) rotate(2deg); opacity: 1; }
  100% { transform: scale(1) rotate(0); }
}
.mx-nav-bottom-hit {
  -webkit-tap-highlight-color: transparent;
}
@media (prefers-reduced-motion: reduce) {
  .mx-nav-backdrop, .mx-nav-sheet, .mx-nav-hit, .mx-nav-link, .pill-pop { animation:none !important; transition:none !important; scroll-behavior:auto !important; }
}
</style>`;
}

/**
 * Script client autonome : il sérialise le contrôleur LIFO du socle et son
 * adaptateur DOM, puis ajoute uniquement le câblage spécifique au mobile
 * (historique, sous-menus, délégation des déclencheurs, resize 768 px).
 * Aucun listener n'est ajouté sans chemin de nettoyage explicite (AC-15).
 */
export function renderMobileNavigationClientScript(): string {
  const controllerSource = createOverlayController.toString();
  const bindingsSource = attachOverlayDomBindings.toString();

  return `<script data-mx-mobile-nav>
(function () {
  var createOverlayController = ${controllerSource};
  var attachOverlayDomBindings = ${bindingsSource};
  // tsx/esbuild injecte un helper __name(...) dans le source des fonctions
  // sérialisées via toString(). Il n'existe pas côté navigateur : no-op.
  var __name = function (fn) { return fn; };

  // Le script est injecté dans <head> : aucun panneau n'existe encore au
  // moment de l'évaluation. Toute l'initialisation attend donc le DOM.
  function boot() {
  var PANEL_IDS = ['${MOBILE_PANEL_IDS.drawer}', '${MOBILE_PANEL_IDS.create}', '${MOBILE_PANEL_IDS.notifications}', '${MOBILE_PANEL_IDS.palette}'];
  var panels = PANEL_IDS.filter(function (id) { return !!document.getElementById(id); });
  if (!panels.length) return;

  var openedAt = 0;
  var historyPushed = false;
  var navigating = false;
  var lastTrigger = null;
  var openSubmenu = null;
  var cleanups = [];

  function triggersFor(id) {
    var selector = '[data-overlay-trigger="' + id + '"]';
    var found = Array.prototype.slice.call(document.querySelectorAll(selector));
    if (!found.length && id === '${MOBILE_PANEL_IDS.drawer}') {
      found = Array.prototype.slice.call(document.querySelectorAll('[onclick*="toggleMobileDrawer"]'));
    } else if (!found.length && id === '${MOBILE_PANEL_IDS.create}') {
      found = Array.prototype.slice.call(document.querySelectorAll('[onclick*="toggleMobileCreateSheet"]'));
    } else if (!found.length && id === '${MOBILE_PANEL_IDS.notifications}') {
      found = Array.prototype.slice.call(document.querySelectorAll('[onclick*="toggleMobileNotificationsSheet"]'));
    } else if (!found.length && id === '${MOBILE_PANEL_IDS.palette}') {
      found = Array.prototype.slice.call(document.querySelectorAll('[onclick*="openCommandPalette"]'));
    }
    return found;
  }

  var triggerIds = {};
  panels.forEach(function (id) {
    var trigger = triggersFor(id)[0];
    if (!trigger) return;
    if (!trigger.id) trigger.id = 'mx-trigger-' + id;
    triggerIds[id] = trigger.id;
    triggersFor(id).forEach(function (el) {
      el.setAttribute('aria-controls', id);
      el.setAttribute('aria-haspopup', 'dialog');
      el.setAttribute('aria-expanded', 'false');
    });
  });

  function showPanel(id) {
    var panel = document.getElementById(id);
    if (!panel) return;
    panel.classList.remove('hidden');
    panel.classList.add('is-open');
    if (id === '${MOBILE_PANEL_IDS.palette}') panel.classList.add('flex');
  }
  function hidePanel(id) {
    var panel = document.getElementById(id);
    if (!panel) return;
    panel.classList.remove('is-open', 'flex');
    panel.classList.add('hidden');
  }
  function syncTriggers() {
    panels.forEach(function (id) {
      var open = controller.isOpen(id);
      triggersFor(id).forEach(function (el) { el.setAttribute('aria-expanded', open ? 'true' : 'false'); });
    });
  }

  var controller = createOverlayController({
    onOpen: function (id) {
      lastTrigger = document.activeElement;
      showPanel(id);
      openedAt = Date.now();
      if (controller.openIds().length === 1 && !navigating) {
        try { history.pushState({ mosaixOverlay: id }, ''); historyPushed = true; } catch (e) { /* history inaccessible (contexte sandboxé) : panneau déjà affiché, historyPushed reste à false */ }
      }
    },
    onClose: function (id) {
      hidePanel(id);
      if (controller.openIds().length === 0 && historyPushed && !navigating) {
        historyPushed = false;
        try { history.back(); } catch (e) { /* retour arrière refusé (état déjà consommé) : fermeture du panneau déjà effectuée */ }
      }
    },
    onRestoreFocus: function (id, triggerId) {
      var target = triggerId ? document.getElementById(triggerId) : lastTrigger;
      if (target && target.isConnected && typeof target.focus === 'function') target.focus();
      lastTrigger = null;
    }
  });

  var detachDom = attachOverlayDomBindings(controller, {
    doc: document,
    resolvePanel: function (id) { return document.getElementById(id); },
    triggerIds: triggerIds
  });
  cleanups.push(detachDom);
  cleanups.push(controller.subscribe(syncTriggers));

  // Ouverture / fermeture : une seule porte d'entrée pour tous les déclencheurs.
  function toggle(id) {
    if (!document.getElementById(id)) return;
    if (controller.isOpen(id)) controller.close(id);
    else controller.open(id, triggerIds[id]);
  }
  window.__mosaixNavOverlay = {
    controller: controller,
    toggle: toggle,
    open: function (id) { if (!controller.isOpen(id)) controller.open(id, triggerIds[id]); },
    close: function (id) { controller.close(id); },
    closeAll: function () { navigating = true; controller.closeAll(); navigating = false; }
  };

  // Sous-menus : profondeur 1, Escape revient d'un niveau avant de fermer (R5).
  function closeSubmenu() {
    if (!openSubmenu) return false;
    var panel = document.getElementById(openSubmenu);
    var toggleEl = panel && panel.previousElementSibling;
    if (panel) panel.hidden = true;
    if (toggleEl && toggleEl.hasAttribute('data-mx-submenu-toggle')) toggleEl.setAttribute('aria-expanded', 'false');
    openSubmenu = null;
    if (toggleEl && typeof toggleEl.focus === 'function') toggleEl.focus();
    return true;
  }

  function onClick(event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    var subToggle = target.closest('[data-mx-submenu-toggle]');
    if (subToggle) {
      var id = subToggle.getAttribute('aria-controls');
      var panel = document.getElementById(id);
      if (panel) {
        if (openSubmenu && openSubmenu !== id) closeSubmenu();
        var willOpen = panel.hidden;
        panel.hidden = !willOpen;
        subToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        openSubmenu = willOpen ? id : null;
        if (willOpen) {
          var first = panel.querySelector('.mx-nav-link');
          if (first && typeof first.focus === 'function') first.focus();
        }
      }
      event.preventDefault();
      return;
    }
    if (target.closest('[data-mx-submenu-back]')) { closeSubmenu(); event.preventDefault(); return; }
    if (target.closest('[data-overlay-close]')) {
      var root = target.closest('[data-overlay]') || target.closest('[data-overlay-backdrop]');
      if (root) {
        var rootId = root.closest('[data-overlay-backdrop]') ? root.closest('[data-overlay-backdrop]').id : root.id;
        if (rootId === 'mobile-drawer-panel') rootId = '${MOBILE_PANEL_IDS.drawer}';
        controller.close(rootId);
      }
      event.preventDefault();
      return;
    }
    // Fermeture après navigation effective : toute la pile avant le rendu.
    var link = target.closest('a[href]');
    if (link && controller.openIds().length > 0) {
      var inPanel = link.closest('[data-overlay], [data-overlay-backdrop]');
      if (inPanel) window.__mosaixNavOverlay.closeAll();
    }
  }

  function onKeyDown(event) {
    if (event.key !== 'Escape') return;
    if (closeSubmenu()) { event.preventDefault(); event.stopImmediatePropagation(); }
  }

  // Prévention des interactions accidentelles : la tap d'ouverture ne peut
  // pas refermer le panneau dans les 250 ms qui suivent.
  function onClickCapture(event) {
    if (Date.now() - openedAt < 250 && event.target === document.getElementById('${MOBILE_PANEL_IDS.drawer}')) {
      event.stopPropagation();
    }
  }

  function onPopState() {
    openedAt = 0;
    historyPushed = false;
    // Fermeture du seul panier ouvert (le drawer) avec restauration de focus
    var openIds = controller.openIds();
    if (openIds.length > 0) {
      var topId = openIds[openIds.length - 1];
      controller.close(topId);
    }
  }

  function onResize() {
    if (window.innerWidth >= 768 && controller.openIds().length > 0) window.__mosaixNavOverlay.closeAll();
  }

  document.addEventListener('click', onClick);
  document.addEventListener('click', onClickCapture, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('popstate', onPopState);
  window.addEventListener('resize', onResize, { passive: true });
  cleanups.push(function () {
    document.removeEventListener('click', onClick);
    document.removeEventListener('click', onClickCapture, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('resize', onResize);
  });

  // Palette : IDs canoniques (T1/D09). Les fonts de repli restent dans le
  // script historique mais ne sont jamais les seuls à résoudre l'action.
  window.__mosaixNavPalette = {
    open: function () {
      // Un panneau absent du DOM ne doit ni verrouiller le scroll ni rendre
      // la page inerte : on sort avant tout effet de bord.
      if (!document.getElementById('${MOBILE_PANEL_IDS.palette}')) return;
      controller.open('${MOBILE_PANEL_IDS.palette}', triggerIds['${MOBILE_PANEL_IDS.palette}']);
    },
    close: function () { controller.close('${MOBILE_PANEL_IDS.palette}'); }
  };
  var paletteInput = document.getElementById('mosaix-cmd-input');
  if (paletteInput && typeof paletteInput.focus === 'function') {
    cleanups.push(controller.subscribe(function () {
      if (controller.isOpen('${MOBILE_PANEL_IDS.palette}')) setTimeout(function () { paletteInput.focus(); }, 0);
    }));
  }
  // ── Encoche liquide de la barre inférieure (maquette IAM) ──────────────
  // Le SVG découpe une encoche concave sous l'item actif et la pastille
  // flottante glisse vers cet item. Aucun état métier n'est dupliqué ici :
  // l'item actif est celui que le SSR a marque aria-current="page".
  function initMobileNotch() {
    var nav = document.querySelector('[data-mobile-bottom-nav]');
    if (!nav) return;
    var items = Array.prototype.slice.call(nav.querySelectorAll('[data-mobile-index]'));
    if (!items.length) return;
    var fill = nav.querySelector('[data-mobile-nav-fill]');
    var stroke = nav.querySelector('[data-mobile-nav-stroke]');
    var pill = nav.querySelector('[data-mobile-nav-pill]');
    var pillIcon = nav.querySelector('[data-mobile-pill-icon]');
    var notchX = null, notchRaf = 0;

    function activeIndex() {
      for (var i = 0; i < items.length; i++) {
        if (items[i].getAttribute('aria-current') === 'page') return i;
      }
      for (var j = 0; j < items.length; j++) {
        if (items[j].getAttribute('data-mobile-page') === 'true') return j;
      }
      return -1;
    }

    // Filets r=10 + arc concave r=28 tangents entre eux (géométrie maquette).
    function drawNotch(cx) {
      var W = nav.clientWidth, H = nav.clientHeight;
      if (!W || !H) return;
      var x = Math.max(38, Math.min(W - 38, cx));
      var top = 'M0,0 H' + (x - 37.15).toFixed(2) +
        ' A10,10 0 0 1 ' + (x - 27.4).toFixed(2) + ',7.9' +
        ' A28,28 0 0 0 ' + (x + 27.4).toFixed(2) + ',7.9' +
        ' A10,10 0 0 1 ' + (x + 37.15).toFixed(2) + ',0 H' + W;
      if (fill) fill.setAttribute('d', top + ' V' + H + ' H0 Z');
      if (stroke) stroke.setAttribute('d', top);
      if (pill) pill.style.transform = 'translateX(' + (x - 24).toFixed(2) + 'px)';
      notchX = x;
    }

    function targetX(idx) {
      var nb = nav.getBoundingClientRect();
      var r = items[idx].getBoundingClientRect();
      return r.left - nb.left + r.width / 2;
    }

    function moveNotch(to, animate) {
      cancelAnimationFrame(notchRaf);
      if (!animate || notchX === null || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        drawNotch(to);
        return;
      }
      var from = notchX, t0 = performance.now(), dur = 520;
      var ease = function (t) { var c1 = 1.25, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
      var step = function (now) {
        var t = Math.min(1, (now - t0) / dur);
        drawNotch(from + (to - from) * ease(t));
        if (t < 1) notchRaf = requestAnimationFrame(step);
      };
      notchRaf = requestAnimationFrame(step);
    }

    function place(animate) {
      var idx = activeIndex();
      if (idx < 0) return;
      if (pillIcon) {
        var nextIcon = items[idx].getAttribute('data-mobile-icon') || 'person';
        if (pillIcon.textContent !== nextIcon) {
          pillIcon.textContent = nextIcon;
          if (animate) { pillIcon.classList.remove('pill-pop'); void pillIcon.offsetWidth; pillIcon.classList.add('pill-pop'); }
        }
      }
      // La pastille affiche l'icône de l'item actif : masquer l'icône propre
      // de cet item (et restaurer les autres) pour ne jamais voir deux
      // icônes — notamment quand le repli client désigne un item que le SSR
      // n'a pas marqué aria-current (donc sans sa classe opacity-0).
      for (var i = 0; i < items.length; i++) {
        var iconEl = items[i].querySelector('.mobile-nav-icon');
        if (iconEl) iconEl.style.opacity = i === idx ? '0' : '';
      }
      moveNotch(targetX(idx), animate);
    }

    var raf = 0;
    function onNotchResize() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () { place(false); });
    }

    place(false);
    window.addEventListener('resize', onNotchResize, { passive: true });
    window.addEventListener('load', onNotchResize);
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(function () { place(false); });
    }
    cleanups.push(function () {
      cancelAnimationFrame(notchRaf);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onNotchResize);
      window.removeEventListener('load', onNotchResize);
    });
  }
  // DOM prêt : on peut mesurer la barre et dessiner l'encoche.
  initMobileNotch();

  window.addEventListener('pagehide', function () {
    cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* un cleanup en échec ne doit pas empêcher les suivants ni le vidage de la liste */ } });
    cleanups.length = 0;
  }, { once: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
</script>`;
}
