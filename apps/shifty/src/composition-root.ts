/**
 * @ijideals/shifty — Public composition contract.
 * `src/server/bac-wiring.ts` imports only this module (never the domain,
 * infrastructure or route layers) to register the Shell descriptor.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createShiftyDescriptor } from "./presentation/shifty-view.js";
import {
  InMemoryEventBus,
  InMemoryIdempotencyStore,
} from "./infrastructure/in-memory-support.js";
import {
  createDbTransactionRunner,
  createOrmShiftyStores,
} from "./infrastructure/orm-repositories.js";
import type { ShiftyConfig, ShiftyServices } from "./application/shifty-services.js";

export { createShiftyDescriptor };
export type { ShiftyConfig, ShiftyServices } from "./application/shifty-services.js";
export { ProviderWebhookUseCase } from "./application/webhooks.use-cases.js";
export { GetPaymentIntentUseCase } from "./application/payment-intents.use-cases.js";

/**
 * Phase 5 P5.3.2 : bundle de services câblé ORM pour les compositions Shell
 * qui doivent LIRE l'état d'un PaymentIntent (orchestration billetterie).
 * Même composition que le loader du BAC ; le store d'idempotence reste
 * mémoire by-design (jamais garde d'orchestration billetterie — l'autorité
 * durable est la corrélation Booking, P5.3.0/P5.3.2).
 */
export function createShiftyWiredServices(
  db: DatabasePort,
  config: ShiftyConfig = {},
): ShiftyServices {
  return {
    ...createOrmShiftyStores(db),
    idempotencyStore: new InMemoryIdempotencyStore(),
    eventBus: new InMemoryEventBus(),
    config,
    runInTransaction: createDbTransactionRunner(db),
  };
}

/** Standard alias (M-006 Lot 3) — delegates to {@link createShiftyDescriptor}. */
export function createWiredDescriptor(_db?: unknown, _ctx?: unknown) {
  return createShiftyDescriptor();
}
