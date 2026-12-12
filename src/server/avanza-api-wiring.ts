/**
 * @server - Avenza API wiring (composition root helper).
 *
 * `/api/avanza/*` sert le contrôleur du BAC (même repository Postgres que
 * le descriptor SSR) via la factory publique du BAC. Même patron que
 * booking-api-wiring : mémoïsé par DatabasePort ; le dispatcher ne
 * connaît que `buildAvanzaServices` injecté (OCP).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { Router } from "@mosaix/http";
import { mountAvanzaWiredRoutes } from "../../apps/avanza/src/composition-root.js";
import { createBookingSessionPort } from "./booking-session-wiring.js";

export interface AvanzaApiServices {
  router: Router;
}

const cache = new WeakMap<DatabasePort, AvanzaApiServices>();

export function buildAvanzaServices(db: DatabasePort): AvanzaApiServices {
  let services = cache.get(db);
  if (!services) {
    const router = new Router();
    mountAvanzaWiredRoutes(router, db, createBookingSessionPort(db));
    services = { router };
  }
  return services;
}
