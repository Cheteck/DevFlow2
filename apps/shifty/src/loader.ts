/**
 * shifty — BacRuntimeDescriptor loader
 * Centralized BAC for payments, refunds, ledger, wallets and escrow.
 * Isolated by tenant/Space, idempotent, extensible multi-PSP.
 *
 * Phase-2 hexagonal layout: routes live in `presentation/http/`,
 * middlewares in `presentation/middlewares/`; `initialize` composes the
 * typed `ShiftyServices` bundle (stores + transaction runner +
 * idempotency + event bus) that route/middleware factories receive.
 * Route paths are unchanged.
 */

import type {
  BacInitContext,
  BacContainer,
  BacManifest,
  BacRuntimeDescriptor as BacRuntimeDescriptorType,
  LoadedMiddlewareRegistration,
  LoadedRouteRegistration,
} from "@mosaix/contracts/bac";
import type { DatabasePort } from "@mosaix/ports-database";
import { JwtService, resolveJwtSecrets } from "@mosaix/auth";
import { z } from "zod";
import {
  InMemoryIdempotencyStore,
  InMemoryEventBus,
} from "./infrastructure/in-memory-support.js";
import {
  createDbTransactionRunner,
  createOrmShiftyStores,
} from "./infrastructure/orm-repositories.js";
import {
  createNullShiftyServices,
  type ShiftyServices,
  type ShiftyServicesResolver,
} from "./application/shifty-services.js";
import type { TokenVerifierPort } from "./application/ports/token-verifier.port.js";

type MutableBacContainer = BacContainer & { set: (token: string, value: unknown) => void };

/** Services composed by `initialize`; route factories resolve lazily (null-object before init). */
let currentServices: ShiftyServices | undefined;
const getServices: ShiftyServicesResolver = () => currentServices ?? createNullShiftyServices();

export const manifest: BacManifest = {
  id: "shifty",
  version: "1.0.0",
  displayName: "Shifty — Payment & Financial Infrastructure",
  description: "BAC centralisé pour paiements, remboursements, ledger, wallets et escrow. Isolé par tenant/Space, idempotent, extensible multi-PSP.",
  routes: [
    { method: "POST", path: "/api/shifty/payment-intents", handler: "presentation/http/payment-intents/create.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/confirm", handler: "presentation/http/payment-intents/confirm.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/authorize", handler: "presentation/http/payment-intents/authorize.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/capture", handler: "presentation/http/payment-intents/capture.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/cancel", handler: "presentation/http/payment-intents/cancel.post" },
    { method: "GET", path: "/api/shifty/payment-intents/:id", handler: "presentation/http/payment-intents/get.get" },
    { method: "GET", path: "/api/shifty/payment-intents", handler: "presentation/http/payment-intents/list.get" },

    { method: "POST", path: "/api/shifty/refunds", handler: "presentation/http/refunds/create.post" },
    { method: "GET", path: "/api/shifty/refunds/:id", handler: "presentation/http/refunds/get.get" },
    { method: "GET", path: "/api/shifty/refunds", handler: "presentation/http/refunds/list.get" },
    { method: "POST", path: "/api/shifty/refunds/:id/retry", handler: "presentation/http/refunds/retry.post" },

    { method: "GET", path: "/api/shifty/wallets/:ownerType/:ownerId", handler: "presentation/http/wallets/get.get" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/recharge", handler: "presentation/http/wallets/recharge.post" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-hold", handler: "presentation/http/wallets/escrow-hold.post" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-release", handler: "presentation/http/wallets/escrow-release.post" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/payout", handler: "presentation/http/wallets/payout.post" },

    { method: "GET", path: "/api/shifty/ledger/entries", handler: "presentation/http/ledger/get.get" },
    { method: "GET", path: "/api/shifty/ledger/balance", handler: "presentation/http/ledger/balance.get" },
    { method: "GET", path: "/api/shifty/ledger/reconcile", handler: "presentation/http/ledger/reconcile.get" },

    { method: "POST", path: "/api/shifty/webhooks/:provider", handler: "presentation/http/webhooks/provider.post" }
  ],
  middlewares: [
    { phase: "request", handler: "presentation/middlewares/auth.required", priority: 100 },
    { phase: "request", handler: "presentation/middlewares/tenant.resolve", priority: 90 },
    { phase: "request", handler: "presentation/middlewares/idempotency.check", priority: 80, match: { methods: ["POST"] } },
    { phase: "request", handler: "presentation/middlewares/space.resolve", priority: 70 }
  ],
  dependencies: ["citadelle"],
  provides: ["shifty.payment.intent", "shifty.refund", "shifty.ledger", "shifty.wallet"],
  configSchema: z.object({
    defaultProvider: z.enum(["satim", "stripe", "manual", "wallet"]),
    supportedProviders: z.array(z.string()),
    defaultCommissionRateBps: z.number().int().min(0).max(10000).default(500),
    escrowEnabled: z.boolean().default(true),
    webhookSecrets: z.object({
      satim: z.string().optional(),
      stripe: z.string().optional(),
    }).optional(),
    idempotencyKeyTtlDays: z.number().int().default(30),
  }),
  configDefaults: {
    defaultProvider: "manual",
    supportedProviders: ["manual", "wallet"],
    defaultCommissionRateBps: 500,
    escrowEnabled: true,
    idempotencyKeyTtlDays: 30,
  },
};

async function loadRoutes(): Promise<readonly LoadedRouteRegistration[]> {
  const [
    { createPaymentIntentHandler },
    { createConfirmPaymentIntentHandler },
    { createAuthorizePaymentIntentHandler },
    { createCapturePaymentIntentHandler },
    { createCancelPaymentIntentHandler },
    { createGetPaymentIntentHandler },
    { createListPaymentIntentsHandler },
    { createCreateRefundHandler },
    { createGetRefundHandler },
    { createListRefundsHandler },
    { createRetryRefundHandler },
    { createGetWalletHandler },
    { createRechargeWalletHandler },
    { createEscrowHoldHandler },
    { createEscrowReleaseHandler },
    { createPayoutHandler },
    { createListLedgerEntriesHandler },
    { createGetWalletBalanceHandler },
    { createReconcileLedgerHandler },
    { createProviderWebhookHandler },
  ] = await Promise.all([
    import("./presentation/http/payment-intents/create.post.js"),
    import("./presentation/http/payment-intents/confirm.post.js"),
    import("./presentation/http/payment-intents/authorize.post.js"),
    import("./presentation/http/payment-intents/capture.post.js"),
    import("./presentation/http/payment-intents/cancel.post.js"),
    import("./presentation/http/payment-intents/get.get.js"),
    import("./presentation/http/payment-intents/list.get.js"),
    import("./presentation/http/refunds/create.post.js"),
    import("./presentation/http/refunds/get.get.js"),
    import("./presentation/http/refunds/list.get.js"),
    import("./presentation/http/refunds/retry.post.js"),
    import("./presentation/http/wallets/get.get.js"),
    import("./presentation/http/wallets/recharge.post.js"),
    import("./presentation/http/wallets/escrow-hold.post.js"),
    import("./presentation/http/wallets/escrow-release.post.js"),
    import("./presentation/http/wallets/payout.post.js"),
    import("./presentation/http/ledger/get.get.js"),
    import("./presentation/http/ledger/balance.get.js"),
    import("./presentation/http/ledger/reconcile.get.js"),
    import("./presentation/http/webhooks/provider.post.js"),
  ]);

  return [
    { method: "POST", path: "/api/shifty/payment-intents", handler: createPaymentIntentHandler(getServices) },
    { method: "POST", path: "/api/shifty/payment-intents/:id/confirm", handler: createConfirmPaymentIntentHandler(getServices) },
    { method: "POST", path: "/api/shifty/payment-intents/:id/authorize", handler: createAuthorizePaymentIntentHandler(getServices) },
    { method: "POST", path: "/api/shifty/payment-intents/:id/capture", handler: createCapturePaymentIntentHandler(getServices) },
    { method: "POST", path: "/api/shifty/payment-intents/:id/cancel", handler: createCancelPaymentIntentHandler(getServices) },
    { method: "GET", path: "/api/shifty/payment-intents/:id", handler: createGetPaymentIntentHandler(getServices) },
    { method: "GET", path: "/api/shifty/payment-intents", handler: createListPaymentIntentsHandler(getServices) },

    { method: "POST", path: "/api/shifty/refunds", handler: createCreateRefundHandler(getServices) },
    { method: "GET", path: "/api/shifty/refunds/:id", handler: createGetRefundHandler(getServices) },
    { method: "GET", path: "/api/shifty/refunds", handler: createListRefundsHandler(getServices) },
    { method: "POST", path: "/api/shifty/refunds/:id/retry", handler: createRetryRefundHandler(getServices) },

    { method: "GET", path: "/api/shifty/wallets/:ownerType/:ownerId", handler: createGetWalletHandler(getServices) },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/recharge", handler: createRechargeWalletHandler(getServices) },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-hold", handler: createEscrowHoldHandler(getServices) },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-release", handler: createEscrowReleaseHandler(getServices) },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/payout", handler: createPayoutHandler(getServices) },

    { method: "GET", path: "/api/shifty/ledger/entries", handler: createListLedgerEntriesHandler(getServices) },
    { method: "GET", path: "/api/shifty/ledger/balance", handler: createGetWalletBalanceHandler(getServices) },
    { method: "GET", path: "/api/shifty/ledger/reconcile", handler: createReconcileLedgerHandler(getServices) },

    { method: "POST", path: "/api/shifty/webhooks/:provider", handler: createProviderWebhookHandler(getServices) },
  ];
}

/** Production token verifier: `@mosaix/auth` JwtService (secret + rotation previous secrets from env). */
function createJwtTokenVerifier(): TokenVerifierPort {
  const { current, previous } = resolveJwtSecrets();
  const jwt = new JwtService({ secret: current, previousSecrets: previous });
  return {
    verifyRawToken: (rawToken) => jwt.verifyRaw(rawToken),
  };
}

async function loadMiddlewares(): Promise<readonly LoadedMiddlewareRegistration[]> {
  const [
    { createAuthRequiredMiddleware },
    { tenantResolve },
    { createIdempotencyCheckMiddleware },
    { spaceResolve },
  ] = await Promise.all([
    import("./presentation/middlewares/auth.required.js"),
    import("./presentation/middlewares/tenant.resolve.js"),
    import("./presentation/middlewares/idempotency.check.js"),
    import("./presentation/middlewares/space.resolve.js"),
  ]);

  return [
    {
      phase: "request",
      handler: createAuthRequiredMiddleware(createJwtTokenVerifier()),
      priority: 100,
    },
    {
      phase: "request",
      handler: tenantResolve,
      priority: 90,
    },
    {
      phase: "request",
      handler: createIdempotencyCheckMiddleware(getServices),
      priority: 80,
      match: {
        methods: ["POST"],
      },
    },
    {
      phase: "request",
      handler: spaceResolve,
      priority: 70,
    },
  ];
}

async function initialize(context: BacInitContext) {
  const config = context.config;
  const container = context.container as MutableBacContainer;
  const dbPort =
    container.get<DatabasePort>("databasePort") ??
    container.get<DatabasePort>("db");

  if (!dbPort) {
    throw new Error(
      "[shifty] DatabasePort required: pass databasePort or db (no in-memory fallback in production).",
    );
  }

  const stores = createOrmShiftyStores(dbPort);
  const runInTransaction = createDbTransactionRunner(dbPort);
  // eslint-disable-next-line no-restricted-syntax -- store d'idempotence volatil by-design (aucun adapter DB dans Shifty) ; la persistance métier passe par les repositories ORM.
  const idempotencyStore = new InMemoryIdempotencyStore();
  // eslint-disable-next-line no-restricted-syntax -- bus d'événements in-process by-design ; il n'est pas un stockage métier.
  const eventBus = new InMemoryEventBus();

  const services: ShiftyServices = {
    ...stores,
    idempotencyStore,
    eventBus,
    config: config as ShiftyServices["config"],
    runInTransaction,
  };
  currentServices = services;

  container.set("shifty.config", config);
  container.set("shifty.idempotencyStore", idempotencyStore);
  container.set("shifty.paymentIntents", stores.paymentIntents);
  container.set("shifty.refunds", stores.refunds);
  container.set("shifty.wallets", stores.wallets);
  container.set("shifty.escrowHolds", stores.escrowHolds);
  container.set("shifty.payouts", stores.payouts);
  container.set("shifty.webhookEvents", stores.webhookEvents);
  container.set("shifty.financialEntries", stores.financialEntries);
  container.set("shifty.eventBus", eventBus);
  container.set("shifty.services", services);

  context.logger?.debug("[shifty] BAC initialized", {
    defaultProvider: config.defaultProvider,
    supportedProviders: config.supportedProviders,
    defaultCommissionRateBps: config.defaultCommissionRateBps,
    escrowEnabled: config.escrowEnabled,
  });
}

async function shutdown() {
  currentServices = undefined;
}

export const BacRuntimeDescriptor: BacRuntimeDescriptorType = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  shutdown,
};
