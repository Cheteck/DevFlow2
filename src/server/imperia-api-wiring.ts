/**
 * @server — Imperia API wiring (composition root helper).
 *
 * `/api/imperia/*` et la page `/imperia` doivent lire le *même* contrôleur
 * (donc le même registre de politiques et le même repository Postgres) :
 * une politique créée depuis l'UI est immédiatement évaluée, et un réglage
 * modifié depuis l'onglet « Plateforme » est relu au prochain rafraîchissement.
 *
 * Mémoïsé par `DatabasePort` pour ne pas recréer un contrôleur par requête.
 * L'hydratation des politiques persistées est faite une seule fois, avant la
 * première réponse, pour que la liste ne soit jamais vide après un restart.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createImperiaGovernanceController } from "../../apps/imperia/src/composition-root.js";
import type { ImperiaGovernanceController } from "../../apps/imperia/src/composition-root.js";

interface ImperiaServices {
  controller: ImperiaGovernanceController;
}

let cached:
  | {
      db: DatabasePort;
      services: ImperiaServices;
      hydrated: Promise<number>;
    }
  | null = null;

/**
 * Builds (once) the Imperia governance controller backed by the shared
 * database. The returned promise resolves after persisted policies have been
 * loaded into the in-memory registry.
 */
export async function buildImperiaServices(
  db: DatabasePort,
): Promise<ImperiaServices> {
  if (!cached || cached.db !== db) {
    const controller = createImperiaGovernanceController(db);
    cached = {
      db,
      services: { controller },
      hydrated: controller.loadPersistedPolicies(),
    };
  }
  // A hydration failure must not make the whole governance surface
  // unavailable: the registry simply starts empty (and the controller logs it).
  await cached.hydrated.catch(() => 0);
  return cached.services;
}
