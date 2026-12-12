/**
 * @server - Booking API wiring (composition root helper).
 *
 * `/api/booking/*` sert le contrôleur du BAC (même repository Postgres que
 * le descriptor SSR) via le factory public du BAC. Même patron que
 * booking/solara : mémoïsé par DatabasePort dans le composition root du BAC ;
 * le dispatcher ne connaît que `buildBookingServices` injecté (OCP).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { Router } from "@mosaix/http";
import { mountBookingWiredRoutes } from "../../apps/booking/src/composition-root.js";
import {
  createBookingSpaceMembershipReader,
  createSessionEligibilityPort,
} from "./booking-session-wiring.js";

export interface BookingApiServices {
  router: Router;
}

const cache = new WeakMap<DatabasePort, BookingApiServices>();

export function buildBookingServices(db: DatabasePort): BookingApiServices {
  let services = cache.get(db);
  if (!services) {
    const router = new Router();
    // Phase 4c : hook d'éligibilité Avenza injecté dans le service Booking
    // (fail-closed pour les créneaux event.session, voir booking-session-wiring).
    mountBookingWiredRoutes(router, db, {
      sessionEligibility: createSessionEligibilityPort(db),
      // Délégation provider-Space (P4c) : appartenance vérifiée via le
      // kernel Spaces dédié, paresseusement (fail-closed sans reader).
      spaceMembershipReader: createBookingSpaceMembershipReader(db),
    });
    services = { router };
    cache.set(db, services);
  }
  return services;
}
