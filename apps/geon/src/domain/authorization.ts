/**
 * @ijideals/geon — Domain: authorization rules (pure).
 *
 * Rules extracted verbatim from the former domain service: permission
 * checks and space/visibility read rules. No infrastructure, no ports —
 * the application service calls these functions.
 */

import type { GeoArea, Place, UUID } from "./types.js";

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

/** Règle de lecture d'un lieu selon sa visibilité (pure). */
export function canReadPlace(place: Place, auth: AuthorizationContext): boolean {
  switch (place.visibility) {
    case "public":
      return true;
    case "space":
      return place.spaceId === auth.spaceId || hasPermission(auth, "geon:place:read:tenant");
    case "private":
      return place.ownerId === auth.userId || hasPermission(auth, "geon:place:read:tenant");
    case "unlisted":
      return place.ownerId === auth.userId || hasPermission(auth, "geon:place:read:tenant");
    default:
      return hasPermission(auth, "geon:place:read:tenant");
  }
}

/** Règle de lecture d'une zone (pure ; une zone sans Space est globale). */
export function canReadArea(area: GeoArea, auth: AuthorizationContext): boolean {
  if (!area.spaceId) return true;
  return area.spaceId === auth.spaceId || hasPermission(auth, "geon:area:read:tenant");
}
