/**
 * @server — Beam API wiring (composition root helper).
 *
 * Le descripteur `/beam` et les routes `/api/beam/*` partagent le même service
 * de domaine (donc le même repository Postgres). Mémoïsé par `DatabasePort`
 * pour éviter de recréer un service à chaque requête.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createBeamMessagingService } from "../../apps/beam/src/composition-root.js";
import type { BeamMessagingPort } from "./routes/beam-routes.js";

let cached: { db: DatabasePort; service: BeamMessagingPort } | null = null;

export function buildBeamServices(db: DatabasePort): {
  messagingService: BeamMessagingPort;
} {
  if (!cached || cached.db !== db) {
    cached = { db, service: createBeamMessagingService(db) };
  }
  return { messagingService: cached.service };
}
