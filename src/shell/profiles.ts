import type * as http from "node:http";
import type { URL } from "node:url";
import {
  listSpaceContextsForViewer,
  parseActiveSpaceCookie,
  resolveSpaceContextForViewer,
  type SpaceContext,
} from "./space-context.js";

export interface UserProfile {
  id: string;
  name: string;
  handle: string;
  role: "member" | "moderator" | "admin";
  roleLabel: string;
  badgeClass: string;
  avatar: string;
  /** Identity email when the profile is resolved from a real session. */
  email?: string;
  allowedBacs: string[]; // BAC IDs visible in Primary Sidebar
  permissions: string[]; // Specific permission strings
}

/**
 * Profils d'affichage neutres — aucune donnée IJIDeals en dur.
 * Ces profils ne sont qu'une projection d'affichage : les permissions
 * réelles sont évaluées côté Runtime (PermissionRegistry), jamais ici.
 */
export const LOCAL_USER_PROFILE: UserProfile = {
  id: "local-user",
  name: "Utilisateur local",
  handle: "@local",
  role: "member",
  roleLabel: "Membre",
  badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/30",
  avatar: "👤",
  allowedBacs: [],
  permissions: [],
};

export const USER_PROFILES: Record<string, UserProfile> = {
  member: { ...LOCAL_USER_PROFILE },
};

export interface SpaceProfile {
  id: string;
  name: string;
  description?: string;
  themeId?: string;
  ownerUserRole: "member" | "moderator" | "admin";
  avatar?: string;
  handle?: string;
  badge: string;
}

/**
 * Neutral local identity (no real session resolution yet — see AUTH-REAL
 * backlog). Nothing person-like is displayed in the UI.
 */

/**
 * @deprecated Compatibilité synchrone des renderers historiques.
 * Le Shell ne peuple plus cette liste depuis une base : les pages reçoivent
 * le `SpaceProfile` résolu et la liste accessible à la requête en cours
 * (voir `resolveActiveSpaceContext`). Conservé vide pour les appelants
 * directs qui passent encore un identifiant de Space aux renderers.
 */
export const SPACES_LIST: SpaceProfile[] = [];

function toSpaceProfile(context: SpaceContext): SpaceProfile {
  return {
    id: context.id,
    name: context.name,
    ...(context.description ? { description: context.description } : {}),
    ...(context.themeId ? { themeId: context.themeId } : {}),
    // Projection d'affichage uniquement : l'appartenance a déjà été vérifiée
    // par Spaces. Ce rôle ne sert ni d'autorisation ni de preuve.
    ownerUserRole: "member",
    ...(context.slug ? { handle: `@${context.slug}` } : {}),
    badge: "Space",
  };
}

/** Spaces accessibles au principal, résolus par le BAC Spaces (jamais en SQL ici). */
export async function getAvailableSpaces(
  principalId?: string,
): Promise<SpaceProfile[]> {
  const contexts = await listSpaceContextsForViewer(principalId);
  return contexts.map(toSpaceProfile);
}

export interface ActiveSpaceResolution {
  /** Space actif vérifié pour le principal, ou `null` (aucun repli arbitraire). */
  readonly profile: SpaceProfile | null;
  /** Spaces accessibles au principal, pour le sélecteur de la requête courante. */
  readonly availableSpaces: readonly SpaceProfile[];
  /**
   * Vrai lorsque le cookie de sélection doit être effacé : candidat présent
   * mais non résolu (forgé, hérité, révoqué, autre tenant) ou principal absent.
   */
  readonly shouldClearSelectionCookie: boolean;
}

/**
 * Résout le Space actif d'une requête.
 *
 * Candidat explicite dans l'ordre : `?spaceId=` puis cookie de sélection.
 * Le candidat est toujours revalidé par Spaces pour le principal authentifié :
 * un identifiant hérité de l'ancienne table Shell n'a aucun traitement
 * privilégié et, s'il ne correspond à rien dans `spaces.spaces`, la sélection
 * est effacée. Aucun repli sur un autre Space.
 */
export async function resolveActiveSpaceContext(
  req: http.IncomingMessage,
  parsedUrl: URL,
  principalId?: string,
): Promise<ActiveSpaceResolution> {
  const queryId = parsedUrl.searchParams.get("spaceId")?.trim() || undefined;
  const cookieId = parseActiveSpaceCookie(req);
  const candidateId = queryId ?? cookieId;
  const availableSpaces = principalId ? await getAvailableSpaces(principalId) : [];

  if (!candidateId) {
    return { profile: null, availableSpaces, shouldClearSelectionCookie: false };
  }
  if (candidateId === "none" || !principalId) {
    return {
      profile: null,
      availableSpaces,
      shouldClearSelectionCookie: cookieId !== undefined,
    };
  }

  const context = await resolveSpaceContextForViewer(candidateId, principalId);
  if (!context) {
    return {
      profile: null,
      availableSpaces,
      shouldClearSelectionCookie: cookieId !== undefined,
    };
  }
  return {
    profile: toSpaceProfile(context),
    availableSpaces,
    shouldClearSelectionCookie: false,
  };
}

/** Compatibilité : profil actif seul (voir `resolveActiveSpaceContext`). */
export async function getActiveSpaceProfile(
  req: http.IncomingMessage,
  parsedUrl: URL,
  principalId?: string,
): Promise<SpaceProfile | null> {
  const resolution = await resolveActiveSpaceContext(req, parsedUrl, principalId);
  return resolution.profile;
}

export function getActiveUserProfile(
  _req: http.IncomingMessage,
  _parsedUrl: URL,
): UserProfile {
  return LOCAL_USER_PROFILE;
}

/**
 * @deprecated Catalogue de BAC IJIDeals en dur. Le Shell autonome ne doit
 * contenir aucun BAC codé en dur : les BAC sont déclarés via la
 * configuration déclarative (ShellConfiguration.bacContributions) et
 * découverts par le Runtime (ApplicationDiscovery). Conservé pour la
 * rétrocompatibilité des tests existants.
 */
/* AUDIT-RESET a055b8e (2026-10-13) — TRAVAIL DE SESSION NON RETROUVÉ, ÉTAT COHÉRENT.
 * La session annonçait le remplacement de 'identity' par 'citadelle' dans CANONICAL_BAC_IDS (5 occurrences
 * de "identity" subsistent dont ci-dessous ; dernier commit du fichier : df95068, antérieur à la session).
 * État actuel cohérent : les deux suites de tests (shell-production-invariants, security-shell-boundaries)
 * attendent toContain("identity"), et bac-access.ts gère déjà l'alias identity→citadelle. Aucune régression
 * fonctionnelle — décision produit à reprendre explicitement (renommer l'ID canonique OU garder l'alias),
 * en mettant à jour ensemble ce catalogue, les profils et les deux suites de tests. */
export const CANONICAL_BAC_IDS = [
  "identity",
  "solara",
  "solidarity",
  "imperia",
  "spaces",
  "commerce",
  "developer-portal",
  "portfolio",
  "booking",
  "beam",
  "subscription",
  "inventory",
] as const;

export type CanonicalBacId = (typeof CANONICAL_BAC_IDS)[number];

export function isCanonicalBacId(bacId: string): bacId is CanonicalBacId {
  return CANONICAL_BAC_IDS.includes(bacId as CanonicalBacId);
}

export function validateUserPermissions(permissions: string[]): {
  valid: string[];
  invalid: string[];
} {
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const perm of permissions) {
    if (!perm || typeof perm !== "string" || !perm.includes(":")) {
      invalid.push(perm);
      continue;
    }
    const [bacPrefix] = perm.split(":");
    if (isCanonicalBacId(bacPrefix)) {
      valid.push(perm);
    } else {
      invalid.push(perm);
    }
  }

  return { valid, invalid };
}
