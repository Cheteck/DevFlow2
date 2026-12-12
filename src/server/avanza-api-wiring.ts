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
import {
  createAvenzaWiredService,
  mountAvanzaWiredRoutes,
  type ActorReference,
  type BookingSessionPort,
} from "../../apps/avanza/src/composition-root.js";
import { createBookingSessionPort } from "./booking-session-wiring.js";
import { createGeonPlacePort } from "./geon-place-wiring.js";
import { createSolidarityIncidentPort } from "./solidarity-incident-wiring.js";
import {
  createSolaraAnnouncementPort,
  createSolaraPublicationReader,
} from "./solara-announcement-wiring.js";
import { generateEventIcs } from "./ics-export.js";

export interface AvanzaApiServices {
  router: Router;
  /** Export ICS d'un événement visible (grille/ICS) — résolution par visibilité, 404 générique sinon. */
  resolveEventIcs(eventId: string, actor: ActorReference | null): Promise<string>;
}

const cache = new WeakMap<DatabasePort, AvanzaApiServices>();

export function buildAvanzaServices(db: DatabasePort): AvanzaApiServices {
  let services = cache.get(db);
  if (!services) {
    const router = new Router();
    const bookingSessionPort: BookingSessionPort = createBookingSessionPort(db);
    mountAvanzaWiredRoutes(
      router,
      db,
      bookingSessionPort,
      createGeonPlacePort(db),
      createSolidarityIncidentPort(db),
      createSolaraAnnouncementPort(db),
      createSolaraPublicationReader(db),
    );
    const readService = createAvenzaWiredService(db);
    services = {
      router,
      async resolveEventIcs(eventId, actor) {
        const event = await readService.getEventVisible(eventId, actor);
        return generateEventIcs(event);
      },
    };
  }
  return services;
}
