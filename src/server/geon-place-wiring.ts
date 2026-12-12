/**
 * @server — Wiring GeonPlacePort (Phase 5 P5.2).
 *
 * Implémente le contrat Avenza sur le service Geon câblé : la lecture
 * `getPlace` de Geon applique déjà son pruning de visibilité (G1) — un lieu
 * invisible pour l'acteur est indistinguable d'un lieu absent (null/false,
 * jamais de fuite). Le contexte d'autorisation construit ici ne porte que
 * la permission d'entrée `geon:place:read:tenant` : la visibilité du lieu
 * (public/space/private/unlisted, propriétaire, droit transverse) reste
 * évaluée par Geon lui-même. Limite documentée : les lieux de visibilité
 * « space » ne se résolvent via ce port que pour le propriétaire ou un
 * acteur transverse (pas de contexte Space propagé en v1).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createGeonWiredService } from "../../apps/geon/src/composition-root.js";
import {
  GeonUnavailableError,
  type GeonPlacePort,
} from "../../apps/avanza/src/composition-root.js";
import { resolveTenantId } from "../shell/tenant-context.js";
import type { ActorReference } from "../../apps/avanza/src/composition-root.js";

const cache = new WeakMap<DatabasePort, GeonPlacePort>();

export function createGeonPlacePort(db: DatabasePort): GeonPlacePort {
  let port = cache.get(db);
  if (!port) {
    const geon = createGeonWiredService(db);
    const authFor = (actor: ActorReference) => ({
      userId: actor.actorId,
      roles: [] as string[],
      permissions: ["geon:place:read:tenant"],
      tenantId: resolveTenantId(),
    });
    const toSummary = (place: { id: string; name: string; visibility: string }) => ({
      id: place.id,
      name: place.name,
      visibility: place.visibility,
    });
    port = {
      async getPlaceForActor(placeId, actor) {
        try {
          const place = await geon.getPlace(placeId, authFor(actor));
          return place ? toSummary(place) : null;
        } catch (err) {
          if (err instanceof Error && err.name === "PermissionDeniedError") return null;
          // Message générique exposé (aucun détail pilote/schéma en surface HTTP).
          throw new GeonUnavailableError("Geon indisponible.");
        }
      },
      async assertPlaceUsable(placeId, actor) {
        try {
          return (await geon.getPlace(placeId, authFor(actor))) !== undefined;
        } catch (err) {
          if (err instanceof Error && err.name === "PermissionDeniedError") return false;
          throw new GeonUnavailableError("Geon indisponible.");
        }
      },
    };
    cache.set(db, port);
  }
  return port;
}
