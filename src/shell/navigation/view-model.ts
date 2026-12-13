/**
 * @shell/navigation/view-model — ViewModel de navigation unique (D03).
 *
 * Toutes les surfaces consomment la même projection : le registre résolu par
 * le visiteur, l'état actif dérivé du routeur. Aucune décision d'accès ici.
 */

import type {
  ShellActionViewModel,
  ShellNavItemViewModel,
  ShellNavigationViewModel,
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";
import type { BacAction, ShellConfiguration } from "../config/shell-config.js";
import { resolveBacActions } from "../config/shell-config.js";
import { isNavItemActive, resolveActiveItemId } from "./active.js";
import {
  buildNavRegistry,
  resolveConfigNav,
  toNavViewer,
  type NavRegistryEntry,
  type NavViewer,
  type PermissionProjectionStatus,
} from "./registry.js";

export interface NavigationAuthContext {
  kind: "anonymous" | "authenticated" | "demo";
  profile?: { id?: string; role?: string; permissions?: string[] };
  /** Statut de la projection de permissions (voir `NavViewer`). */
  permissionsStatus?: PermissionProjectionStatus;
}

function queryParamValue(url: string, key: string): string | undefined {
  const query = url.split("#")[0]?.split("?")[1];
  if (!query) return undefined;
  const value = new URLSearchParams(query).get(key)?.trim();
  return value && value.length > 0 ? value : undefined;
}

/**
 * Propagation du contexte Space courant dans les liens de navigation du
 * même pathname : quand l'URL courante cible un Space (`?space=` /
 * `?spaceId=` — consultation ou acting-as), les destinations de la même
 * surface conservent ce paramètre au lieu de retomber sur la sélection par
 * défaut du BAC. Aucune autorisation ici : simple continuité d'affichage.
 */
export function withSpaceContextParam(
  route: string | undefined,
  currentUrl: string,
): string | undefined {
  if (!route) return route;
  const spaceId =
    queryParamValue(currentUrl, "space") ?? queryParamValue(currentUrl, "spaceId");
  if (!spaceId) return route;
  const hashIndex = route.indexOf("#");
  const hash = hashIndex >= 0 ? route.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? route.slice(0, hashIndex) : route;
  const queryIndex = withoutHash.indexOf("?");
  const pathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const currentPathname = currentUrl.split("#")[0]?.split("?")[0] ?? "";
  if (pathname !== currentPathname) return route;
  const params = new URLSearchParams(
    queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "",
  );
  if (params.has("space") || params.has("spaceId")) return route;
  params.set("space", spaceId);
  return `${pathname}?${params.toString()}${hash}`;
}

function toNavItem(entry: NavRegistryEntry, currentUrl: string): ShellNavItemViewModel {
  return {
    id: entry.id,
    label: entry.label,
    route: entry.route,
    icon: entry.icon,
    active: isNavItemActive(entry.route, currentUrl),
    visible: entry.visibleInNavigation,
    group: entry.group,
  };
}

function toAction(entry: NavRegistryEntry, currentUrl: string): ShellActionViewModel {
  return {
    id: entry.id,
    label: entry.label,
    icon: entry.icon,
    route: entry.route,
    type: entry.type,
    active: isNavItemActive(entry.route, currentUrl),
    permission: entry.permission,
  };
}

/** Vue unique consommée par rail, drawer, barre inférieure et palette. */
export function buildShellNavigationViewModel(
  config: ShellConfiguration,
  viewer: NavViewer,
  currentUrl: string,
): ShellNavigationViewModel {
  const resolved = resolveConfigNav(config, viewer);
  const destinations = resolved.filter((entry) => entry.kind === "destination");
  const actions = resolved.filter((entry) => entry.kind === "action");
  const grouped = new Map<string, NavRegistryEntry[]>();
  for (const action of actions) {
    if (!action.group) continue;
    const bucket = grouped.get(action.group) ?? [];
    bucket.push(action);
    grouped.set(action.group, bucket);
  }

  return {
    items: destinations.map((entry) => toNavItem(entry, currentUrl)),
    activeItemId: resolveActiveItemId(resolved, currentUrl),
    branding: {
      platformName: config.branding.platformName,
      defaultThemeId: config.branding.defaultThemeId,
    },
    sections: Array.from(grouped, ([id, items]) => ({
      id,
      label: id,
      items: items.map((entry) => toNavItem(entry, currentUrl)),
    })),
    quickActions: actions
      .filter((entry) => entry.type !== "navigate")
      .map((entry) => toAction(entry, currentUrl)),
    userMenu: [],
    capabilities: {
      commandPalette: config.uiCapabilities.commandPalette,
      notifications: config.uiCapabilities.notifications,
      mobileDrawer: config.uiCapabilities.mobileDrawer,
    },
  };
}

/** Projection primaire compatible avec le contrat existant du Shell. */
export function buildPrimaryNavViewModelFromConfig(
  config: ShellConfiguration,
  auth: NavigationAuthContext,
  currentUrl: string,
): ShellPrimaryNavViewModel {
  const vm = buildShellNavigationViewModel(config, toNavViewer(auth), currentUrl);
  return {
    items: vm.items,
    activeItemId: vm.activeItemId,
    branding: vm.branding,
  };
}

/** Projection secondaire : mêmes données que la vue unifiée, aucun nouvel algo d'actif. */
export function buildSecondaryNavViewModelFromConfig(
  config: ShellConfiguration,
  bacId: string,
  currentUrl: string,
): ShellSecondaryNavViewModel | undefined {
  const cleanBacId = bacId.replace(/^@(?:apps|ijideals)\//, "");
  const bac = config.bacContributions.find(
    (entry) => entry.id === cleanBacId || entry.id === bacId,
  );
  if (!bac) return undefined;

  // Source unique : `resolveBacActions` a déjà fusionné l'ancien `actionGroups`
  // et reporté `group` / `groupLabel` sur chaque action.
  const resolvedActions = resolveBacActions(bac);

  // Un seul item actif par niveau (règle de `active.ts`) : deux actions peuvent
  // partager le même chemin (`/spaces` et `/spaces?view=mine`), seule la plus
  // spécifique doit être surlignée.
  const activeItemId = resolveActiveItemId(
    resolvedActions.flatMap((action) =>
      action.route ? [{ id: action.id, route: action.route }] : [],
    ),
    currentUrl,
  );
  const toViewModelAction = (action: BacAction): ShellActionViewModel => ({
    id: action.id,
    label: action.label,
    icon: action.icon,
    route: withSpaceContextParam(action.route, currentUrl),
    type: action.type,
    active: action.id === activeItemId,
    badge: action.badge,
    badgeClass: action.badgeClass,
    permission: action.permission,
  });
  const grouped = new Map<string, { label: string; icon?: string; actions: BacAction[] }>();
  for (const action of resolvedActions) {
    if (!action.group) continue;
    const bucket = grouped.get(action.group) ?? {
      label: action.groupLabel ?? action.group,
      icon: action.groupIcon,
      actions: [],
    };
    bucket.actions.push(action);
    grouped.set(action.group, bucket);
  }

  const navigateAction = resolvedActions.find((action) => action.type === "navigate");

  return {
    bacId: bac.id,
    bacName: bac.name,
    bacRoute: bac.route,
    contextTitle: bac.name,
    contextSubtitle: undefined,
    actions: resolvedActions.map(toViewModelAction),
    groups:
      grouped.size > 0
        ? Array.from(grouped, ([id, group]) => ({
            id,
            label: group.label,
            icon: group.icon,
            actions: group.actions.map(toViewModelAction),
          }))
        : undefined,
    cta: navigateAction ? toViewModelAction(navigateAction) : undefined,
  };
}

/** Accès au registre complet pour les tests et le diagnostic de configuration. */
export function getNavRegistry(config: ShellConfiguration): NavRegistryEntry[] {
  return buildNavRegistry(config);
}
