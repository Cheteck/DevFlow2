/**
 * @ijideals/geon — Application: mapping contexte d'exécution → autorisation (lot 8.1).
 *
 * Suit la convention des BACs frères (ADR-0047) : le kernel appelle
 * `executor(input, context)` avec `context = {principal?, tenant, callerApp}`
 * (`CapabilityExecutionContext`, `packages/core/src/capability-registry.ts`) ;
 * l'owner dérive son contexte d'autorisation du seul contexte vérifié —
 * jamais de l'input client — et refuse fail-closed quand le principal
 * authentifié est absent (précédents `apps/spaces/src/index.ts` et
 * `apps/solara/src/index.ts`, qui lèvent alors une erreur d'autorisation).
 *
 * Les interfaces ci-dessous sont structurelles et locales (miroirs de
 * `GrantPrincipal` / `TenantIdentity` de `@mosaix/types`) : geon ne prend
 * pas de dépendance `@mosaix/core` pour ce mapping, et les objets réels du
 * kernel/SDK leur sont structurellement compatibles. L'erreur levée est
 * celle du domaine geon (`PermissionDeniedError`), déjà utilisée par le
 * service — pas celle de `@mosaix/core` des frères.
 */

import type { AuthorizationContext } from "../domain/authorization.js";
import { PermissionDeniedError } from "../domain/types.js";

/**
 * Miroir structurel de `GrantPrincipal` (`@mosaix/types`).
 * `permissions` est un champ optionnel d'extension : le principal du kernel
 * n'en porte pas (seuls `app`/`userId`/`roles`), mais le transport HTTP de
 * geon oui (`RequestAuth`, `presentation/http/geon-routes.ts`). Absent → `[]`.
 */
export interface GeonPrincipalLike {
  readonly app?: string;
  readonly userId?: string;
  readonly roles?: readonly string[];
  readonly permissions?: readonly string[];
}

/** Miroir structurel de `TenantIdentity` (`@mosaix/types`). */
export interface GeonTenantLike {
  readonly tenantId?: string;
  readonly organizationId?: string;
  readonly spaceId?: string;
}

/** Miroir structurel de `CapabilityExecutionContext` (`@mosaix/core`, ADR-0047). */
export interface GeonCapabilityExecutionContextLike {
  readonly principal?: GeonPrincipalLike;
  readonly tenant: GeonTenantLike;
  readonly callerApp: string;
}

/**
 * Construit le `AuthorizationContext` du domaine depuis le contexte
 * d'exécution vérifié. Fail-closed :
 * - principal absent ou `userId` vide (après trim) → `PermissionDeniedError` ;
 * - tenant sans `tenantId` ni `organizationId` → `PermissionDeniedError`
 *   (`tenantId = tenant.tenantId ?? tenant.organizationId`, convention frères).
 */
export function toAuthorizationContext(
  context: GeonCapabilityExecutionContextLike,
): AuthorizationContext {
  const userId = context?.principal?.userId?.trim() ?? "";
  if (!userId) {
    throw new PermissionDeniedError("geon", "authenticate", { reason: "missing-principal" });
  }

  const tenantId =
    context?.tenant?.tenantId?.trim() || context?.tenant?.organizationId?.trim() || "";
  if (!tenantId) {
    throw new PermissionDeniedError("geon", "authenticate", { reason: "missing-tenant" });
  }

  const spaceId = context?.tenant?.spaceId?.trim() ?? "";

  return {
    userId,
    roles: [...(context.principal?.roles ?? [])],
    permissions: [...(context.principal?.permissions ?? [])],
    tenantId,
    ...(spaceId ? { spaceId } : {}),
  };
}

/**
 * Injection des permissions du manifeste (arbitrage Q3-A, lot 8.3).
 *
 * Le contexte mappé (8.1) ne porte que les permissions éventuellement
 * présentes sur le principal — le principal du kernel (`GrantPrincipal`)
 * n'en porte pas. Or le kernel a déjà vérifié AVANT d'appeler l'exécuteur
 * que le principal effectif détient chaque permission déclarée par la
 * capability (mode `all` par défaut, `AuthorizationError` sinon —
 * `executeCapability`, `packages/core/src/kernel.ts`). Quand geon est
 * dans ce régime (permission unique déclarée vérifiée en mode `all`),
 * les permissions déclarées peuvent donc être injectées dans le
 * `AuthorizationContext` remis au service : ce sont exactement celles
 * que le kernel vient de garantir pour cet appel.
 *
 * Garde-fou : en mode `any`, le kernel ne garantit qu'UNE permission
 * parmi celles déclarées — injecter l'ensemble serait un passe-droit.
 * Aucune injection dans ce mode : les permissions du principal, issues
 * du mapping 8.1, sont conservées telles quelles.
 *
 * Fonction pure : `auth` n'est jamais muté ; hors mode `any`, un nouvel
 * objet est retourné avec `permissions` remplacées par la copie des
 * permissions du manifeste.
 */
export function withManifestPermissions(
  auth: AuthorizationContext,
  manifestPermissions: readonly string[],
  permissionMode?: string,
): AuthorizationContext {
  if (permissionMode === "any") {
    return auth;
  }
  return { ...auth, permissions: [...manifestPermissions] };
}
