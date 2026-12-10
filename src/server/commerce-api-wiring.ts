/**
 * @server - Commerce API wiring (composition root helper).
 *
 * `/api/commerce/*` doit servir le même contrôleur que celui que le BAC
 * compose pour ses tests (service Postgres) : createCommerceWiredController
 * (composition root public du BAC) + mountCommerceControllerRoutes sur le
 * Router SDK. Le dispatcher ne connaît que la factory injectée
 * `buildCommerceServices` (OCP, même règle que Solara).
 *
 * Mémoïsé par DatabasePort (WeakMap) : une seule instance controller/router
 * par base, jamais recréée par requête.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { Router } from "@mosaix/http";
import {
  createCommerceWiredController,
  mountCommerceControllerRoutes,
} from "../../apps/commerce/src/composition-root.js";

export interface CommerceApiServices {
  router: Router;
}

const cache = new WeakMap<DatabasePort, CommerceApiServices>();

export function buildCommerceServices(db: DatabasePort): CommerceApiServices {
  let services = cache.get(db);
  if (!services) {
    const controller = createCommerceWiredController(db);
    const router = new Router();
    mountCommerceControllerRoutes(router, controller);
    services = { router };
    cache.set(db, services);
  }
  return services;
}
