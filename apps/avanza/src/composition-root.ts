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
export { avenzaAdminPages } from "./presentation/admin-pages.js";
export { avenzaContributions } from "./presentation/avanza-contributions.js";
export { createAvenzaDescriptor };

/**
 * Wired descriptor (production) : la vue liste les événements réels du
 * repository ORM PostgreSQL. Même patron que createBookingWiredDescriptor.
 */
export function createAvenzaWiredDescriptor(db: DatabasePort) {
  const repository = new OrmAvanzaRepository(db);
  return createAvenzaDescriptor({ eventSource: repository });
}

/** Standard alias — delegates to {@link createAvenzaWiredDescriptor}. */
export function createWiredDescriptor(db: DatabasePort, _ctx?: unknown) {
  return createAvenzaWiredDescriptor(db);
}

/**
 * Wired HTTP controller for the Shell surface (`/api/avanza/events/*`).
 * Same Postgres repository as the descriptor (capacity gate persisted).
 */
export function createAvenzaWiredController(db: DatabasePort): AvanzaController {
  return new AvanzaController(createAvenzaWiredService(db));
}

/**
 * Wired service (lecture viewer « Mon agenda ») : même repository Postgres
 * que le contrôleur HTTP. Exposé pour la composition Shell read-only, qui
 * ne connaît que ce contrat public.
 */
export function createAvenzaWiredService(db: DatabasePort): AvanzaService {
  return new AvanzaService(new OrmAvanzaRepository(db));
}

export function mountAvanzaWiredRoutes(router: import("@mosaix/http").Router, db: DatabasePort): void {
  mountAvanzaControllerRoutes(router, createAvenzaWiredController(db));
}
