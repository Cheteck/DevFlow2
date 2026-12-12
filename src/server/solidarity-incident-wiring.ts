/**
 * @server — Wiring SolidarityIncidentPort (Phase 5 P5.4).
 *
 * Implémente le contrat Avenza sur le service Solidarity câblé (composition
 * root public du BAC) : `incidentExists` résout la référence opaque sur
 * l'identifiant ou le code métier de l'incident. Aucune table Solidarity
 * n'est lue directement (pas de couplage cross-BAC) et aucune donnée
 * d'incident ne transite : seul un booléen d'existence est consommé.
 *
 * Limite documentée : `getIncidentsAsync` de Solidarity journalise et
 * retourne une liste vide en cas d'erreur — côté Avenza, cela reste
 * fail-closed à l'écriture (création refusée) et signale
 * `resolved:false` en lecture (référence morte ou source indisponible,
 * jamais présentée comme résolue).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createSolidarityComposition } from "../../apps/solidarity/src/composition-root.js";
import type { SolidarityIncidentPort } from "../../apps/avanza/src/composition-root.js";

const cache = new WeakMap<DatabasePort, SolidarityIncidentPort>();

export function createSolidarityIncidentPort(db: DatabasePort): SolidarityIncidentPort {
  let port = cache.get(db);
  if (!port) {
    const governanceAnchorSecret = process.env.MOSAIX_APP_KEY?.trim() || undefined;
    const composition = createSolidarityComposition(undefined, {
      databasePort: db,
      governanceAnchorSecret,
    });
    const solidarity = composition.solidarityService;
    port = {
      async incidentExists(incidentRef) {
        const ref = incidentRef?.trim();
        if (!ref) return false;
        const incidents = await solidarity.getIncidentsAsync();
        return incidents.some((incident) => incident.id === ref || incident.code === ref);
      },
    };
    cache.set(db, port);
  }
  return port;
}
