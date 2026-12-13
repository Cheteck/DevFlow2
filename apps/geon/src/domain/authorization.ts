/**
 * @ijideals/geon — Domain: authorization rules (pure).
 *
 * Rules extracted verbatim from the former domain service: permission
 * checks and space/visibility read rules. No infrastructure, no ports —
 * the application service calls these functions.
 */

import type { GeoArea, GeoLocation, Place, UUID } from "./types.js";

/**
 * Contexte d'autorisation pour les opérations.
 */
export interface AuthorizationContext {
  readonly userId: UUID;
  readonly roles: readonly string[];
  readonly permissions: readonly string[];
  readonly spaceId?: UUID;
  readonly tenantId: UUID;
}

/**
 * Vérifie si l'utilisateur a une permission.
 */
export function hasPermission(ctx: AuthorizationContext, permission: string): boolean {
  if (ctx.permissions.includes("*")) return true;
  if (ctx.permissions.includes(permission)) return true;
  if (ctx.roles.some((r) => ["admin", "superadmin", "super-admin", "platform-admin", "platform_admin"].includes(r))) return true;
  return false;
}

/**
 * Vérifie si l'utilisateur peut gérer une ressource dans un Space.
 */
export function canManageInSpace(ctx: AuthorizationContext, resourceSpaceId?: UUID): boolean {
  if (!resourceSpaceId) return hasPermission(ctx, "geon:place:manage:tenant") || hasPermission(ctx, "geon:place:manage:tenant");
  if (ctx.spaceId && ctx.spaceId === resourceSpaceId) {
    return hasPermission(ctx, "geon:place:manage:tenant") || hasPermission(ctx, "geon:place:manage:tenant");
  }
  return hasPermission(ctx, "geon:place:manage:tenant");
}

/**
 * Droit explicite transverse (G1) : rôle plateforme admin ou wildcard `*`.
 * La seule permission `geon:place:read:tenant` n'est PAS un droit explicite
 * sur les lieux privés/unlisted ou hors Space de l'acteur : l'appelant la
 * détient déjà pour franchir le garde-fou d'entrée du service, elle ne peut
 * donc pas servir à autoriser la lecture d'un lieu d'autrui (cf. étude
 * GEON-LOCATION-WORKFLOWS §3/§5 : un lieu privé d'un Space ne se résout pas
 * depuis un autre Space, même avec la permission de lecture tenant).
 */
function hasExplicitTransverseRight(auth: AuthorizationContext): boolean {
  if (auth.permissions.includes("*")) return true;
  return auth.roles.some((r) => ["admin", "superadmin", "super-admin", "platform-admin", "platform_admin"].includes(r));
}

function isPlaceOwner(place: Place, auth: AuthorizationContext): boolean {
  return place.ownerId !== undefined && place.ownerId === auth.userId;
}

/**
 * Portée de lisibilité dérivée du contexte d'autorisation, poussée au
 * repository pour filtrer AVANT pagination (critère d'activation 12-11).
 * Même sémantique que `canReadPlace`.
 */
export function readableScopeFor(auth: AuthorizationContext): {
  userId: UUID;
  spaceId?: UUID;
  transverse: boolean;
} {
  return {
    userId: auth.userId,
    spaceId: auth.spaceId,
    transverse: hasExplicitTransverseRight(auth),
  };
}

/** Règle de lecture d'un lieu selon sa visibilité (pure, G1). */
export function canReadPlace(place: Place, auth: AuthorizationContext): boolean {
  switch (place.visibility) {
    case "public":
      return true;
    case "space":
      return (
        hasExplicitTransverseRight(auth) ||
        isPlaceOwner(place, auth) ||
        (place.spaceId !== undefined && place.spaceId === auth.spaceId)
      );
    case "private":
    case "unlisted":
      return hasExplicitTransverseRight(auth) || isPlaceOwner(place, auth);
    default:
      return hasExplicitTransverseRight(auth) || isPlaceOwner(place, auth);
  }
}

/**
 * Règle de lecture d'une position (pure, G1) — équivalent `locations` de
 * `canReadPlace`. Le lieu parent (`place`), quand la position en référence
 * un (`location.placeId`), fait foi pour le propriétaire et le Space :
 * - parent absent alors qu'un `placeId` est porté, ou parent illisible par
 *   l'acteur → refus (fail-closed, jamais de fuite via la position) ;
 * - `public` : lisible dès que le parent l'est (ou sans parent) ;
 * - `space` : propriétaire du parent ou acteur du même Space que le parent
 *   (sans parent, aucun contexte Space n'est vérifiable → refus hors droit
 *   transverse) ;
 * - `private`/`ephemeral` : propriétaire du parent uniquement (ou droit
 *   transverse) — la présence d'un `consentId` ne confère aucun droit au
 *   lecteur, et une position `private`/`ephemeral` sans parent n'a aucun
 *   propriétaire vérifiable → refus hors droit transverse.
 */
export function canReadLocation(
  location: GeoLocation,
  auth: AuthorizationContext,
  place?: Place,
): boolean {
  const transverse = hasExplicitTransverseRight(auth);
  if (location.placeId) {
    if (!place || !canReadPlace(place, auth)) return false;
    const owner = isPlaceOwner(place, auth);
    switch (location.privacyLevel) {
      case "public":
        return true;
      case "space":
        return (
          transverse ||
          owner ||
          (place.spaceId !== undefined && place.spaceId === auth.spaceId)
        );
      case "private":
      case "ephemeral":
        return transverse || owner;
      default:
        return transverse || owner;
    }
  }
  switch (location.privacyLevel) {
    case "public":
      return true;
    case "space":
    case "private":
    case "ephemeral":
      return transverse;
    default:
      return transverse;
  }
}

/** Règle de lecture d'une zone (pure ; une zone sans Space est globale). */
export function canReadArea(area: GeoArea, auth: AuthorizationContext): boolean {
  if (!area.spaceId) return true;
  return area.spaceId === auth.spaceId || hasPermission(auth, "geon:area:read:tenant");
}
