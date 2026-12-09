/**
 * Navigation secondaire pilotée par l'expérience.
 *
 * Le Shell ne connaît aucun BAC : il résout la surface de l'URL courante dans
 * `experienceSurfaceRegistry`, puis projette son slot `navigation` avec
 * `NavigationEngine`. Les items, groupes, badges et l'état actif viennent
 * entièrement du moteur — aucun HTML de BAC n'est réutilisé, aucun item n'est
 * codé en dur.
 *
 * Repli : si aucune surface ne correspond (ou si elle n'expose pas de slot
 * `navigation`), la navigation déclarative de configuration est utilisée. Le
 * Shell ne rend donc jamais une sidebar vide pour un BAC existant.
 */
import {
  NavigationEngine,
  createContributionRegistry,
  experienceContributionRegistry,
  experienceSurfaceRegistry,
  type ContributionRegistry,
  type ResolvedNavigationItem,
  type SurfaceRegistry,
} from "@mosaix/experience-engine";
import type { ContributionContract } from "@mosaix/contracts";
import type {
  ShellActionGroupViewModel,
  ShellActionViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";
import { withSpaceContextParam } from "./view-model.js";

/** Slot de navigation d'une surface. */
const NAVIGATION_SLOT_ID = "navigation";

export interface ExperienceSecondaryNavOptions {
  /** URL relative courante (`/spaces?view=dashboard&page=team`). */
  readonly url: string;
  readonly bacId: string;
  readonly bacName: string;
  readonly bacRoute: string;
  /**
   * Features métier activées du Space courant.
   * `undefined` = pas de filtre ; tableau (même vide) = filtre strict.
   */
  readonly enabledCapabilities?: readonly string[];
  /**
   * Permissions du viewer pour l'affichage. Vide ou contenant `*` = pas de
   * filtre (dette connue : le SSR ne projette pas encore les permissions).
   */
  readonly visiblePermissions?: readonly string[];
  /** Navigation déclarative de repli quand aucune surface ne correspond. */
  readonly fallback?: ShellSecondaryNavViewModel;
  /** Injection de test ; par défaut les registres partagés du moteur. */
  readonly surfaceRegistry?: SurfaceRegistry;
  readonly contributionRegistry?: ContributionRegistry;
  /**
   * Contributions déjà résolues et filtrées par le moteur (M-007). Quand
   * fourni (même vide) : utilisées EXCLUSIVEMENT, jamais de repli sur le
   * registre global ni sur la navigation de configuration — un échec
   * d'enregistrement donne une navigation vide, pas le singleton.
   */
  readonly activeContributions?: readonly ContributionContract[];
}

function toAction(
  item: ResolvedNavigationItem,
  activeItemId: string | undefined,
  currentUrl: string,
): ShellActionViewModel {
  return {
    id: item.id,
    label: item.label,
    ...(item.icon !== undefined ? { icon: item.icon } : {}),
    // Continuité du contexte Space de l'URL courante (acting-as / consultation) :
    // les destinations de la même surface conservent `?space=`.
    route: withSpaceContextParam(item.target, currentUrl),
    type: "navigate",
    // Un seul item actif : `activeItemId` est la décision du moteur. Les cibles
    // parentes (`?view=dashboard`) matchent aussi une page enfant, mais seule
    // la plus spécifique doit être surlignée.
    active: item.id === activeItemId,
    ...(item.badge !== undefined ? { badge: String(item.badge) } : {}),
  };
}

/** Paramètres de requête portés par au moins une cible de navigation. */
function navigationQueryKeys(items: readonly ResolvedNavigationItem[]): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    const query = item.target.split("#")[0]?.split("?")[1];
    if (query === undefined || query.length === 0) continue;
    for (const key of new URLSearchParams(query).keys()) keys.add(key);
  }
  return keys;
}

function queryOf(url: string): URLSearchParams {
  return new URLSearchParams(url.split("#")[0]?.split("?")[1] ?? "");
}

/**
 * L'item actif ne doit pas être un parent dont la cible ignore un paramètre de
 * navigation présent dans l'URL (ex. `?page=orders` quand la page est masquée
 * par une capacité non activée : la vue d'ensemble ne doit pas être surlignée).
 *
 * Seuls les paramètres réellement portés par une cible de navigation comptent :
 * `space`, `tenant`, etc. restent du contexte et n'invalident pas l'état actif.
 */
function refineActiveItemId(
  items: readonly ResolvedNavigationItem[],
  url: string,
  activeItemId: string | undefined,
  declaredKeys: ReadonlySet<string>,
): string | undefined {
  if (activeItemId === undefined) return undefined;
  const active = items.find((item) => item.id === activeItemId);
  if (active === undefined) return undefined;

  const current = queryOf(url);
  const target = queryOf(active.target);

  for (const [key, value] of current.entries()) {
    if (!declaredKeys.has(key)) continue;
    if (target.get(key) !== value) return undefined;
  }
  return activeItemId;
}

/**
 * Une liste de visibilité vide — ou contenant le wildcard `*` — ne filtre
 * rien. `resolveContributions` interprète `visiblePermissions` comme une liste
 * explicite (ET) et ne connaît pas `*` : le traduire ici évite de masquer toute
 * la navigation.
 */
function normalizePermissions(
  permissions: readonly string[] | undefined,
): readonly string[] | undefined {
  if (permissions === undefined || permissions.length === 0) return undefined;
  if (permissions.includes("*")) return undefined;
  return permissions;
}

/**
 * Construit la navigation secondaire d'une surface, ou le repli déclaratif.
 */
export function buildExperienceSecondaryNav(
  options: ExperienceSecondaryNavOptions,
): ShellSecondaryNavViewModel | undefined {
  const surfaces = options.surfaceRegistry ?? experienceSurfaceRegistry;
  const resolvedMode = options.activeContributions !== undefined;
  let contributions: ContributionRegistry;
  if (resolvedMode) {
    try {
      const registry = createContributionRegistry();
      for (const contribution of options.activeContributions) {
        registry.register(contribution);
      }
      contributions = registry;
    } catch {
      // Enregistrement incomplet/échoué : échec fermé, jamais le singleton.
      return undefined;
    }
  } else {
    contributions = options.contributionRegistry ?? experienceContributionRegistry;
  }

  const registration = surfaces.matchRoute(options.url);
  const surface = registration?.surface;
  const hasNavigationSlot =
    surface?.slots.some((slot) => slot.id === NAVIGATION_SLOT_ID) ?? false;

  if (surface === undefined || !hasNavigationSlot) {
    return resolvedMode ? undefined : options.fallback;
  }

  const visiblePermissions = normalizePermissions(options.visiblePermissions);

  const engine = new NavigationEngine(contributions);
  const view = engine.resolveNavigationView({
    surfaceId: surface.id,
    slotId: NAVIGATION_SLOT_ID,
    currentUrl: options.url,
    ...(options.enabledCapabilities !== undefined
      ? { activeCapabilities: options.enabledCapabilities }
      : {}),
    ...(visiblePermissions !== undefined ? { visiblePermissions } : {}),
  });

  // Surface connue mais aucun item visible : mieux vaut la navigation
  // déclarative qu'une sidebar vide — sauf en mode résolu, où la liste
  // filtrée par le moteur fait foi (vide = pas de navigation, jamais le
  // singleton ni un repli qui réintroduirait des items exclus).
  if (view.items.length === 0) return resolvedMode ? undefined : options.fallback;

  // Paramètres de navigation déclarés par la surface, indépendamment de la
  // visibilité : une page masquée par une capacité non activée conserve sa clé,
  // ce qui évite de surligner un parent à sa place.
  const declaredKeys = navigationQueryKeys(
    engine.resolveNavigationView({
      surfaceId: surface.id,
      slotId: NAVIGATION_SLOT_ID,
      currentUrl: options.url,
    }).items,
  );

  const activeItemId = refineActiveItemId(
    view.items,
    options.url,
    view.activeItemId,
    declaredKeys,
  );

  const groups: ShellActionGroupViewModel[] = view.groups
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      id: group.id,
      label: group.label,
      actions: group.items.map((item) => toAction(item, activeItemId, options.url)),
    }));

  return {
    bacId: options.bacId,
    bacName: options.bacName,
    bacRoute: options.bacRoute,
    contextTitle: options.bacName,
    contextSubtitle: surface.label,
    actions: view.items.map((item) => toAction(item, activeItemId, options.url)),
    ...(groups.length > 0 ? { groups } : {}),
  };
}
