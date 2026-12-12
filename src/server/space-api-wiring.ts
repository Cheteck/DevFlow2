/**
 * @server — Spaces API wiring (composition root helper).
 *
 * The API dispatcher never imports a BAC's domain/infrastructure layers (DIP).
 * This module is the single place where the Shell obtains the Spaces domain
 * service, through the BAC's public composition contract.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import {
  createSpacesService,
  createSpacesProfileService,
  createSpacesModuleToggleService,
  createSpacesWiredRouter,
  canManageSpaceProfile,
} from "../../apps/spaces/src/composition-root.js";
import type { SpaceCreationServices } from "./api-dispatcher.js";

export function buildSpaceServices(db: DatabasePort): SpaceCreationServices {
  return {
    spaceService: createSpacesService(db),
    spaceProfileService: createSpacesProfileService(db),
    spaceModuleService: createSpacesModuleToggleService(db),
    canManageSpace: canManageSpaceProfile,
    router: createSpacesWiredRouter(db),
  };
}
