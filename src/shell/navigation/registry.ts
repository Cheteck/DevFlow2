/**
 * @shell/navigation/registry — Registre de navigation unique (D01/D02).
 *
 * Projection déclarative dérivée de `ShellConfiguration` : routes, libellés,
 * icônes, permissions et visibilité. Ce module ne prend aucune décision
 * d'accès : le résolveur serveur reste l'autorité (ADR-0010/0017).
 */

import type {
  BacAction,
  BacContribution,
  NavItem,
  ShellConfiguration,
} from "../config/shell-config.js";
import { resolveBacActions } from "../config/shell-config.js";
import { buildBacAccessRule } from "../config/bac-access-rules.js";
import { isBacActivationEnabled } from "../bac-access.js";

export type NavSurface = "desktop" | "mobile" | "palette";
export type NavEntryKind = "destination" | "action";
export type NavBadgeSource = "notifications" | "none";

export interface NavRegistryEntry {
  id: string;
  /**
   * Id du BAC source (destination ou action d'un BAC), porté par
   * `buildNavRegistry` pour le filtre d'activation de
   * `resolveNavRegistry` (M-006 T1 Lot C). Absent pour les `NavItem`
   * globaux du Shell (hors contribution BAC : jamais filtrés par
   * l'activation).
   */
  bacId?: string;
  label: string;
  icon?: string;
  route: string;
  /**
   * Ordre d'affichage explicite (déclaration `order` du NavItem ou du BAC).
   * Absent = après les entrées ordonnées, ordre de déclaration conservé.
   * Les actions héritent de l'`order` de leur BAC pour rester groupées.
   */
  order?: number;
  permission?: string;
  /**
   * Permissions déclaratives du BAC (toutes requises pour l'affichage).
   * Vide ou absente = pas de filtre. Le Runtime reste l'autorité d'accès.
   */
  permissions?: string[];
  requiresAuth: boolean;
  adminOnly: boolean;
  visibleInNavigation: boolean;
  surfaces: NavSurface[];
  group?: string;
  badgeSource: NavBadgeSource;
  type: "navigate" | "open" | "custom";
  kind: NavEntryKind;
}

export interface NavViewer {
  authenticated: boolean;
  admin: boolean;
  permissions: readonly string[];
  /**
   * Statut explicite de la projection de permissions.
   *
   * - `absent`   : aucune projection (viewer sans profil exploitable) ;
   * - `unknown`  : profil présent mais permissions non projetées ;
   * - `loading`  : projection en cours ;
   * - `complete` : projection autoritaire — peut être vide (`[]` = zéro
   *                permission, et non « information manquante »).
   *
   * Absent = inféré : permissions non vides → `complete` ; sinon `complete`
   * pour un visiteur anonyme (zéro permission est un fait) et `unknown` pour
   * une session authentifiée dont la projection n'est pas encore branchée.
   *
   * Ce statut ne sert qu'à l'affichage. Il n'accorde jamais d'autorisation :
   * le Runtime (`PermissionRegistry.check`) reste l'autorité.
   */
  permissionsStatus?: PermissionProjectionStatus;
}

export type PermissionProjectionStatus =
  | "absent"
  | "unknown"
  | "loading"
  | "complete";

const ALL_SURFACES: NavSurface[] = ["desktop", "mobile", "palette"];

function fromNavItem(item: NavItem): NavRegistryEntry {
  return {
    id: item.id,
    label: item.label,
    icon: item.icon,
    route: item.route,
    ...(item.order !== undefined ? { order: item.order } : {}),
    permission: item.permission,
    requiresAuth: Boolean(item.permission),
    adminOnly: false,
    visibleInNavigation: item.visible !== false,
    surfaces: [...ALL_SURFACES],
    group: item.category,
    badgeSource: "none",
    type: "navigate",
    kind: "destination",
  };
}

function fromBac(bac: BacContribution): NavRegistryEntry {
  const rule = buildBacAccessRule(bac);
  const audience = rule.audience;
  const publicViews = rule.publicViews ?? rule.anonymousViews;
  return {
    id: bac.id,
    bacId: bac.id,
    label: bac.name,
    icon: bac.icon,
    route: bac.route,
    ...(bac.order !== undefined ? { order: bac.order } : {}),
    requiresAuth:
      audience === "authenticated" && !publicViews.includes(bac.defaultView ?? ""),
    adminOnly: rule.adminOnly === true,
    ...(bac.permissions !== undefined
      ? { permissions: bac.permissions }
      : {}),
    visibleInNavigation: bac.visibleInNavigation,
    surfaces: [...ALL_SURFACES],
    group: "applications",
    badgeSource: "none",
    type: "navigate",
    kind: "destination",
  };
}

function fromAction(
  action: BacAction,
  bac: BacContribution,
): NavRegistryEntry {
  return {
    id: action.id,
    bacId: bac.id,
    label: action.label,
    icon: action.icon,
    route: action.route ?? "#",
    ...(bac.order !== undefined ? { order: bac.order } : {}),
    permission: action.permission,
    // Une action sans permission hérite de l'audience du BAC ; une action
    // protégée par permission exige toujours une session.
    requiresAuth:
      buildBacAccessRule(bac).audience === "authenticated" ||
      Boolean(action.permission),
    adminOnly: false,
    visibleInNavigation: true,
    surfaces: [...ALL_SURFACES],
    group: action.groupLabel ?? action.group,
    // Référence de source, jamais un compteur littéral (D10).
    badgeSource: "none",
    type: action.type,
    kind: "action",
  };
}

/**
 * Construit le registre complet, y compris les entrées non visibles.
 *
 * Ordre de toutes les surfaces (D03) : `order` explicite croissant, puis
 * ordre de déclaration (les entrées sans `order` restent après les ordonnées,
 * dans leur séquence initiale — tri stable par index). Les actions héritant
 * de l'`order` de leur BAC restent groupées avec sa destination.
 */
export function buildNavRegistry(config: ShellConfiguration): NavRegistryEntry[] {
  const entries: NavRegistryEntry[] = [];
  const seenActionIds = new Set<string>();

  for (const group of config.navigation.groups) {
    for (const item of group.items) {
      entries.push({ ...fromNavItem(item), group: group.label });
    }
  }
  for (const item of config.navigation.globalItems) {
    entries.push(fromNavItem(item));
  }
  for (const bac of config.bacContributions) {
    entries.push(fromBac(bac));
    // Source unique : `resolveBacActions` fusionne l'ancien `actionGroups`
    // et déduplique. Aucun second passage sur `actionGroups` ici.
    for (const action of resolveBacActions(bac)) {
      if (seenActionIds.has(action.id)) continue;
      seenActionIds.add(action.id);
      entries.push(fromAction(action, bac));
    }
  }
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        (a.entry.order ?? Number.POSITIVE_INFINITY) -
          (b.entry.order ?? Number.POSITIVE_INFINITY) || a.index - b.index,
    )
    .map(({ entry }) => entry);
}

/**
 * Invariant du registre : identifiants uniques et routes relatives à la
 * racine Shell. À appeler au chargement de configuration.
 */
export function assertNavRegistry(entries: readonly NavRegistryEntry[]): void {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (ids.has(entry.id)) {
      throw new Error(`[NavRegistry] identifiant dupliqué: ${entry.id}`);
    }
    ids.add(entry.id);
    if (!entry.route.startsWith("/")) {
      throw new Error(
        `[NavRegistry] route relative à la racine attendue pour ${entry.id}: ${entry.route}`,
      );
    }
  }
}

/**
 * Statut effectif de la projection de permissions.
 *
 * Une liste vide n'est **jamais** interprétée comme « aucune permission »
 * sans statut `complete` : c'est précisément l'ambiguïté que ce type lève.
 */
function permissionProjectionStatus(
  viewer: NavViewer,
): PermissionProjectionStatus {
  if (viewer.permissionsStatus !== undefined) return viewer.permissionsStatus;
  if (viewer.permissions.length > 0) return "complete";
  return viewer.authenticated ? "unknown" : "complete";
}

/**
 * Projection d'affichage pour un visiteur : visibilité, auth, admin et
 * permissions. Aucune de ces conditions n'accorde un accès — elle masque
 * seulement une entrée de navigation (D02).
 */
export function resolveNavRegistry(
  entries: readonly NavRegistryEntry[],
  viewer: NavViewer,
): NavRegistryEntry[] {
  const status = permissionProjectionStatus(viewer);
  return entries.filter((entry) => {
    // Activation BAC (M-006 T1 Lot C) : service installé + contribution
    // désactivée → exclue du registre RÉSOLU (destination ET actions du
    // BAC, via `bacId` porté à la construction). `buildNavRegistry`
    // reste complet (même invariant que `visibleInNavigation: false`) :
    // c'est la résolution par visiteur qui masque. Service absent →
    // `isBacActivationEnabled` vaut `true`, comportement inchangé.
    if (entry.bacId !== undefined && !isBacActivationEnabled(entry.bacId)) {
      return false;
    }
    if (!entry.visibleInNavigation) return false;
    if (entry.requiresAuth && !viewer.authenticated) return false;
    if (entry.adminOnly && !viewer.admin) return false;
    if (
      entry.permission &&
      !viewer.permissions.includes(entry.permission)
    ) {
      return false;
    }
    // Les permissions déclaratives d'un BAC ne filtrent que sur une
    // projection `complete`. `absent` / `unknown` / `loading` = pas de filtre
    // (le Runtime tranche). Une projection `complete` vide masque réellement
    // les entrées qui exigent une permission.
    if (
      entry.permissions &&
      entry.permissions.length > 0 &&
      status === "complete" &&
      // `adminOnly` reste la projection d'affichage des surfaces admin :
      // un viewer admin satisfait ses permissions déclaratives même si la
      // projection de permissions du Runtime est encore incomplète.
      !(entry.adminOnly && viewer.admin) &&
      !entry.permissions.every((permission) =>
        viewer.permissions.includes(permission),
      )
    ) {
      return false;
    }
    return true;
  });
}

/** Raccourci pour la configuration : construit le registre puis le résout. */
export function resolveConfigNav(
  config: ShellConfiguration,
  viewer: NavViewer,
): NavRegistryEntry[] {
  return resolveNavRegistry(buildNavRegistry(config), viewer);
}

/** Convertit un contexte d'authentification Serveur en projection de navigation. */
export function toNavViewer(context: {
  kind: "anonymous" | "authenticated" | "demo";
  profile?: { role?: string; permissions?: string[] };
  /** Statut fourni par le composition root quand il sait où en est la projection. */
  permissionsStatus?: PermissionProjectionStatus;
}): NavViewer {
  const role = context.profile?.role?.toLowerCase();
  const permissions = context.profile?.permissions ?? [];
  const permissionsStatus =
    context.permissionsStatus ??
    (permissions.length > 0
      ? "complete"
      : context.kind === "anonymous"
        ? "complete"
        : "unknown");
  return {
    authenticated: context.kind !== "anonymous",
    admin: role === "admin" || context.kind === "demo",
    permissions,
    permissionsStatus,
  };
}
