/**
 * @server — Adaptateur du port de résolution du Space actif.
 *
 * Le Shell transmet uniquement l'identifiant du Principal authentifié. Spaces
 * vérifie l'appartenance depuis `team` (source temporaire d'autorité) et le
 * tenant serveur ; ni les rôles ni les permissions fournis par le Shell ne
 * servent de preuve d'appartenance.
 */
import type { DatabasePort } from "@mosaix/ports-database";
import {
  createSpacesSpaceContextResolver,
  type SpacesSpaceContextResolver,
} from "../../apps/spaces/src/composition-root.js";
import {
  setSpaceContextPort,
  type SpaceContextPort,
} from "../shell/space-context.js";
import { resolveTenantId } from "../shell/tenant-context.js";

/**
 * Fabrique le port Shell au-dessus du resolver Spaces. Le tenant vient
 * uniquement de la configuration serveur (`resolveTenantId`), jamais de la
 * requête. Exporté pour les tests (resolver factice + tenant contrôlé).
 */
export function createSpaceContextPort(
  resolver: SpacesSpaceContextResolver,
  resolveTenant: () => string = resolveTenantId,
): SpaceContextPort {
  return {
    async resolveForViewer(spaceId, viewer) {
      return resolver.resolveForViewer(
        spaceId,
        { principalId: viewer.principalId },
        resolveTenant(),
      );
    },
    async listForViewer(viewer) {
      return resolver.listForViewer(
        { principalId: viewer.principalId },
        resolveTenant(),
      );
    },
  };
}

export function registerSpaceContextPort(db: DatabasePort): void {
  setSpaceContextPort(createSpaceContextPort(createSpacesSpaceContextResolver(db)));
}
