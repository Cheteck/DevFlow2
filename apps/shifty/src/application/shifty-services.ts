/**
 * Typed dependency bundle injected into use cases and HTTP handlers by
 * the loader composition (`loader.ts`). Replaces the former
 * `context.container.get("shifty.*")` string-token lookups in routes.
 *
 * `runInTransaction` gives multi-repository writes one transaction:
 * production wiring runs it on `DatabasePort.transaction` with
 * transaction-bound ORM repositories; test wiring runs it directly on
 * the in-memory stores.
 */
import type { PaymentIntentRepositoryPort } from "../domain/payment-intent-repository.port.js";
import type { RefundRepositoryPort } from "../domain/refund-repository.port.js";
import type { WalletRepositoryPort } from "../domain/wallet-repository.port.js";
import type { EscrowHoldRepositoryPort } from "../domain/escrow-hold-repository.port.js";
import type { PayoutRepositoryPort } from "../domain/payout-repository.port.js";
import type { WebhookEventRepositoryPort } from "../domain/webhook-event-repository.port.js";
import type { FinancialEntryRepositoryPort } from "../domain/financial-entry-repository.port.js";
import type { IdempotencyStorePort } from "../domain/idempotency-store.port.js";
import type { EventBusPort } from "../domain/event-bus.port.js";

export interface ShiftyStores {
  paymentIntents: PaymentIntentRepositoryPort;
  refunds: RefundRepositoryPort;
  wallets: WalletRepositoryPort;
  escrowHolds: EscrowHoldRepositoryPort;
  payouts: PayoutRepositoryPort;
  webhookEvents: WebhookEventRepositoryPort;
  financialEntries: FinancialEntryRepositoryPort;
}

export interface ShiftyWebhookConfig {
  secret?: string;
}

export interface ShiftyConfig {
  defaultCommissionRateBps?: number;
  /** Legacy webhook secret map shape read by the former handler (`config.webhooks[provider].secret`). */
  webhooks?: Record<string, ShiftyWebhookConfig | undefined>;
  webhookSecrets?: { satim?: string; stripe?: string };
}

export interface ShiftyServices extends ShiftyStores {
  idempotencyStore: IdempotencyStorePort;
  eventBus: EventBusPort;
  config: ShiftyConfig;
  runInTransaction<T>(work: (stores: ShiftyStores) => Promise<T>): Promise<T>;
}

/** Resolver handed to route/middleware factories by the loader. */
export type ShiftyServicesResolver = () => ShiftyServices;

/**
 * No-op stores reproducing the former "repository missing from
 * container" observable behavior (empty reads, no-op writes) for calls
 * arriving before `initialize()` ran. Production `initialize()` is
 * fail-fast without a DatabasePort, so this only covers the
 * loadRoutes-before-initialize window of the BacRuntime lifecycle.
 */
export function createNullShiftyServices(config: ShiftyConfig = {}): ShiftyServices {
  const noop = async (): Promise<void> => undefined;
  const stores: ShiftyStores = {
    paymentIntents: {
      get: async () => undefined,
      save: noop,
      listByTenant: async () => [],
    },
    refunds: {
      get: async () => undefined,
      save: noop,
      listByTenant: async () => [],
    },
    wallets: {
      get: async () => undefined,
      save: noop,
      listByTenant: async () => [],
      count: async () => 0,
    },
    escrowHolds: { get: async () => undefined, save: noop },
    payouts: { get: async () => undefined, save: noop },
    webhookEvents: { get: async () => undefined, save: noop },
    financialEntries: { append: noop, listByTenant: async () => [] },
  };
  return {
    ...stores,
    idempotencyStore: {
      has: async () => false,
      get: async () => undefined,
      set: noop,
    },
    eventBus: { subscribe: () => undefined, publish: () => undefined },
    config,
    runInTransaction: (work) => work(stores),
  };
}
