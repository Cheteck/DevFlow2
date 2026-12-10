/**
 * @server — Solara API wiring (composition root helper).
 *
 * `/api/solara/*` doit servir le même contrôleur que celui que le BAC
 * compose pour ses tests d'intégration (service Postgres partagé) :
 * createSolaraWiredController (composition root public du BAC) +
 * mountSolaraControllerRoutes sur le Router SDK. Le dispatcher ne connaît
 * que la factory `buildSolaraServices` injectée (OCP, même règle qu'Imperia).
 *
 * Mémoïsé par DatabasePort (WeakMap) : une seule instance controller/router
 * par base, jamais recréée par requête.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { Router } from "@mosaix/http";
import {
  createSolaraWiredController,
  mountSolaraControllerRoutes,
} from "../../apps/solara/src/composition-root.js";
import { createActorResolverPort } from "./actor-wiring.js";

export interface SolaraApiServices {
  router: Router;
}

const cache = new WeakMap<DatabasePort, SolaraApiServices>();

export function buildSolaraServices(db: DatabasePort): SolaraApiServices {
  let services = cache.get(db);
  if (!services) {
    const controller = createSolaraWiredController(db, {
      actorResolver: createActorResolverPort(db),
    });
    const router = new Router();
    mountSolaraControllerRoutes(router, controller);
    services = { router };
    cache.set(db, services);
  }
  return services;
}
