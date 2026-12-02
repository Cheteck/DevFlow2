/**
 * Adaptateur du port de contexte de surface.
 *
 * Seule la composition root (`src/server/…`) connaît le service de domaine
 * Spaces : le Shell reçoit `enabledCapabilities` via `SurfaceContextPort`, sans
 * importer `apps/spaces`.
 */
import type { DatabasePort } from "@mosaix/ports-database";
import { createSpacesService } from "../../apps/spaces/src/composition-root.js";
import { setSurfaceContextPort } from "../shell/navigation/surface-context.js";

/**
 * Installe le port pour la durée du processus. Idempotent : un second appel
 * remplace l'instance (le service Spaces est sans état, seule la base compte).
 */
export function registerSurfaceContextPort(db: DatabasePort): void {
  const spaces = createSpacesService(db);

  setSurfaceContextPort({
    async getSurfaceContext(spaceId: string) {
      const space = await spaces.getSpaceAsync(spaceId);
      if (space === undefined) return undefined;
      return { enabledCapabilities: space.enabledCapabilities ?? [] };
    },
  });
}
