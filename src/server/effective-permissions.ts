/**
 * @server — Permissions effectives d'un principal de session.
 *
 * Helper partagé (extrait de `routes/solara-routes.ts`, lot 4a Trust) :
 * permissions du profil SSR UNION grants gouvernés
 * (`config/capability-grants.json`) du tenant serveur actif dont le sujet
 * matche l'identité/rôle. Deux couches, préservées telles quelles :
 *
 * 1. cette fonction retourne les permissions de base du profil seules dès
 *    que l'authentification n'est pas strictement positive
 *    (`isAuthenticated !== true`), que le tenant serveur est absent ou que
 *    l'utilisateur est absent — jamais d'enrichissement invité, aucun
 *    fallback inventé ;
 * 2. le construction du principal (côté route) n'a lieu que si
 *    `isAuthenticated === true && tenantId && currentUser` — un état
 *    indéterminé ne produit jamais de principal.
 *
 * Fail-closed : si le chargement des grants échoue, seules les permissions
 * de base sont retournées (la garde aval refusera alors l'accès), et
 * l'échec n'est jamais mis en cache définitivement.
 */

import { join } from "node:path";
import { PermissionRegistry } from "@mosaix/core";
import {
  applyCapabilityGrants,
  loadCapabilityGrants,
  type CapabilityGrant,
} from "@mosaix/server";
import type { UserProfile } from "../shell/profiles.js";

export interface ResolveEffectivePermissionsDeps {
  currentUser?: UserProfile | null;
  tenantId?: string;
  isAuthenticated?: boolean;
  /** Injectable pour les tests ; défaut = grants gouvernés du dépôt. */
  loadGrants?: () => Promise<readonly CapabilityGrant[]>;
}

const GRANTS_PATH = join(process.cwd(), "config", "capability-grants.json");
let grantsCache: Promise<readonly CapabilityGrant[]> | null = null;

function loadGrantsOnce(): Promise<readonly CapabilityGrant[]> {
  let pending = grantsCache;
  if (!pending) {
    // Un échec n'est jamais mis en cache définitivement : la tentative
    // suivante recharge le fichier gouverné.
    pending = loadCapabilityGrants(GRANTS_PATH).catch((err: unknown) => {
      grantsCache = null;
      throw err;
    });
    grantsCache = pending;
  }
  return pending;
}

/**
 * Permissions effectives du principal authentifié : celles du profil SSR
 * UNION les grants gouvernés (config/capability-grants.json) du tenant
 * serveur actif dont le sujet matche l'identité/rôle — jamais enrichies
 * pour un invité, et sans aucun ajout si le chargement échoue (fail-closed :
 * la garde aval refusera alors l'accès).
 */
export async function resolveEffectivePermissions(
  deps: ResolveEffectivePermissionsDeps,
): Promise<string[]> {
  const base = deps.currentUser?.permissions ?? [];
  // Jamais d'enrichissement sans authentification strictement positive et
  // tenant résolu côté serveur : aucun fallback inventé ici.
  if (deps.isAuthenticated !== true || !deps.tenantId || !deps.currentUser) return base;
  try {
    const grants = await (deps.loadGrants ?? loadGrantsOnce)();
    const tenantId = deps.tenantId;
    const principal = {
      userId: deps.currentUser.id,
      roles: [deps.currentUser.role],
    };
    const registry = new PermissionRegistry();
    applyCapabilityGrants(registry, grants);
    const candidates = [...new Set(grants.map((grant) => grant.permission))];
    const granted = candidates.filter((permission) =>
      registry.check(permission, { organizationId: tenantId }, principal),
    );
    return [...new Set([...base, ...granted])];
  } catch {
    return [...base];
  }
}
