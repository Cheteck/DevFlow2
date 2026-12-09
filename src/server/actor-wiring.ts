/**
 * @server — Assemblage du port de résolution d'acteur (Lot 1, DEC-03 option B).
 *
 * Le consommateur (Solara) définit le port ; la composition root du projet
 * enregistre un resolver par namespace propriétaire. Aucun registre central
 * runtime : la map est construite ici et fermée sur le port retourné.
 * Consommateur branché : la surface capability Solara
 * (`solara.profile.read`, Lot 4 tranche 1) via bac-wiring.
 * Ne pas enregistrer ce port = résolution fermée (fail-closed).
 */
import type { DatabasePort } from "@mosaix/ports-database";
import type { OwnerActorResolver } from "@mosaix/contracts";
import { createCitadelleActorResolver } from "../../apps/citadelle/src/composition-root.js";
import { createSpacesActorResolver } from "../../apps/spaces/src/composition-root.js";
import {
  createNamespaceActorResolverPort,
  type ActorResolverPort,
} from "../../apps/solara/src/composition-root.js";
import { resolveTenantId } from "../shell/tenant-context.js";

export function createActorResolversByNamespace(
  db: DatabasePort,
): ReadonlyMap<string, OwnerActorResolver> {
  return new Map<string, OwnerActorResolver>([
    ["citadelle", createCitadelleActorResolver(db)],
    ["spaces", createSpacesActorResolver(db)],
  ]);
}

export function createActorResolverPort(
  db: DatabasePort,
  tenantId: string = resolveTenantId(),
): ActorResolverPort {
  return createNamespaceActorResolverPort(createActorResolversByNamespace(db), {
    tenantId,
  });
}
