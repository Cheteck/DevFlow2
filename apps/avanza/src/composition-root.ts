/**
 * @ijideals/avanza — Public composition contract.
 *
 * The Shell composition root (`src/server/bac-wiring.ts`) may only import
 * this file from the BAC — never `presentation/`, `domain/` or
 * `infrastructure/` directly. It exposes the wired descriptor factory
 * (DB-backed) and the wired HTTP controller mount for `/api/avanza/*`.
 */
import type { DatabasePort } from "@mosaix/ports-database";
import { OrmAvanzaRepository } from "./infrastructure/orm-avanza-repository.js";
import { AvanzaService } from "./application/avanza.service.js";
import { createAvenzaDescriptor } from "./presentation/avanza-view.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";

export { mountAvanzaControllerRoutes };
export {
  AnnouncementAuditError,
  AvanzaValidationError,
  BookingUnavailableError,
  ForbiddenEventActionError,
  GeonUnavailableError,
  IncidentLinkNotFoundError,
  SolaraUnavailableError,
} from "./application/avanza-application-errors.js";
export type { SolaraAnnouncementPort } from "./application/ports/solara-announcement.port.js";
export type { AvanzaPublicationReaderPort } from "./application/ports/avanza-publication-reader.port.js";
export type { GeonPlacePort } from "./application/ports/geon-place.port.js";
export type { SolidarityIncidentPort } from "./application/ports/solidarity-incident.port.js";
export type { BookingSessionPort } from "./application/ports/booking-session.port.js";
export type { ActorReference } from "./domain/avanza.model.js";
export { avenzaAdminPages } from "./presentation/admin-pages.js";
export { avenzaContributions } from "./presentation/avanza-contributions.js";
export { createAvenzaDescriptor };

/**
 * Wired descriptor (production) : la vue liste les événements réels du
 * repository ORM PostgreSQL. Même patron que createBookingWiredDescriptor.
 */
export function createAvenzaWiredDescriptor(
  db: DatabasePort,
  wiringContext?: { avanzaPublicationsService?: unknown },
) {
  const repository = new OrmAvanzaRepository(db);
  const candidate = wiringContext?.avanzaPublicationsService as
    | { listEventPublications?: unknown }
    | undefined;
  const publicationsService =
    candidate && typeof candidate.listEventPublications === "function"
      ? (candidate as import("./presentation/avanza-view.js").AvanzaPublicationsService)
      : undefined;
  const detailService =
    candidate && typeof (candidate as { getEventVisible?: unknown }).getEventVisible === "function"
      ? (candidate as unknown as import("./presentation/avanza-view.js").AvanzaDetailService)
      : undefined;
  return createAvenzaDescriptor({
    eventSource: repository,
    ...(publicationsService ? { publicationsService } : {}),
    ...(detailService ? { detailService } : {}),
  });
}

/** Standard alias — delegates to {@link createAvenzaWiredDescriptor}. */
export function createWiredDescriptor(db: DatabasePort, ctx?: unknown) {
  return createAvenzaWiredDescriptor(
    db,
    ctx as { avanzaPublicationsService?: unknown } | undefined,
  );
}

/**
 * Wired HTTP controller for the Shell surface (`/api/avanza/events/*`).
 * Same Postgres repository as the descriptor (capacity gate persisted).
 */
export function createAvenzaWiredController(
  db: DatabasePort,
  bookingSessionPort?: import("./application/ports/booking-session.port.js").BookingSessionPort,
  geonPlacePort?: import("./application/ports/geon-place.port.js").GeonPlacePort,
  solidarityIncidentPort?: import("./application/ports/solidarity-incident.port.js").SolidarityIncidentPort,
  solaraAnnouncementPort?: import("./application/ports/solara-announcement.port.js").SolaraAnnouncementPort,
  publicationReader?: import("./application/ports/avanza-publication-reader.port.js").AvanzaPublicationReaderPort,
): AvanzaController {
  return new AvanzaController(
    createAvenzaWiredService(
      db,
      bookingSessionPort,
      geonPlacePort,
      solidarityIncidentPort,
      solaraAnnouncementPort,
      publicationReader,
    ),
  );
}

/**
 * Wired service (lecture viewer « Mon agenda ») : même repository Postgres
 * que le contrôleur HTTP. Exposé pour la composition Shell read-only, qui
 * ne connaît que ce contrat public.
 */
export function createAvenzaWiredService(
  db: DatabasePort,
  bookingSessionPort?: import("./application/ports/booking-session.port.js").BookingSessionPort,
  geonPlacePort?: import("./application/ports/geon-place.port.js").GeonPlacePort,
  solidarityIncidentPort?: import("./application/ports/solidarity-incident.port.js").SolidarityIncidentPort,
  solaraAnnouncementPort?: import("./application/ports/solara-announcement.port.js").SolaraAnnouncementPort,
  publicationReader?: import("./application/ports/avanza-publication-reader.port.js").AvanzaPublicationReaderPort,
): AvanzaService {
  return new AvanzaService(new OrmAvanzaRepository(db), {
    ...(bookingSessionPort ? { bookingSessionPort } : {}),
    ...(geonPlacePort ? { geonPlacePort } : {}),
    ...(solidarityIncidentPort ? { solidarityIncidentPort } : {}),
    ...(solaraAnnouncementPort ? { solaraAnnouncementPort } : {}),
    ...(publicationReader ? { publicationReader } : {}),
  });
}

export function mountAvanzaWiredRoutes(
  router: import("@mosaix/http").Router,
  db: DatabasePort,
  bookingSessionPort?: import("./application/ports/booking-session.port.js").BookingSessionPort,
  geonPlacePort?: import("./application/ports/geon-place.port.js").GeonPlacePort,
  solidarityIncidentPort?: import("./application/ports/solidarity-incident.port.js").SolidarityIncidentPort,
  solaraAnnouncementPort?: import("./application/ports/solara-announcement.port.js").SolaraAnnouncementPort,
  publicationReader?: import("./application/ports/avanza-publication-reader.port.js").AvanzaPublicationReaderPort,
): void {
  mountAvanzaControllerRoutes(
    router,
    createAvenzaWiredController(
      db,
      bookingSessionPort,
      geonPlacePort,
      solidarityIncidentPort,
      solaraAnnouncementPort,
      publicationReader,
    ),
  );
}
