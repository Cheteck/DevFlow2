/**
 * shifty — BacRuntimeDescriptor loader
 * Centralized BAC for payments, refunds, ledger, wallets and escrow.
 * Isolated by tenant/Space, idempotent, extensible multi-PSP.
 */

import type { BacInitContext, BacContainer } from "@mosaix/contracts/bac";
import type { DatabasePort } from "@mosaix/ports-database";
import { z } from "zod";
import {
  InMemoryPaymentIntentRepository,
  InMemoryRefundRepository,
  InMemoryWalletRepository,
  InMemoryEscrowHoldRepository,
  InMemoryPayoutRepository,
  InMemoryWebhookEventRepository,
  InMemoryFinancialEntryRepository,
  InMemoryIdempotencyStore,
  InMemoryEventBus,
} from "./infrastructure/in-memory-repositories.js";
import {
  OrmPaymentIntentRepository,
  OrmRefundRepository,
  OrmWalletRepository,
  OrmEscrowHoldRepository,
  OrmPayoutRepository,
  OrmWebhookEventRepository,
  OrmFinancialEntryRepository,
} from "./infrastructure/orm-repositories.js";

type MutableBacContainer = BacContainer & { set: (token: string, value: unknown) => void };

export const manifest = {
  id: "shifty",
  version: "1.0.0",
  displayName: "Shifty — Payment & Financial Infrastructure",
  description: "BAC centralisé pour paiements, remboursements, ledger, wallets et escrow. Isolé par tenant/Space, idempotent, extensible multi-PSP.",
  routes: [
    { method: "POST", path: "/api/shifty/payment-intents", handler: "routes/payment-intents/create.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/confirm", handler: "routes/payment-intents/confirm.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/authorize", handler: "routes/payment-intents/authorize.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/capture", handler: "routes/payment-intents/capture.post" },
    { method: "POST", path: "/api/shifty/payment-intents/:id/cancel", handler: "routes/payment-intents/cancel.post" },
    { method: "GET", path: "/api/shifty/payment-intents/:id", handler: "routes/payment-intents/get.get" },
    { method: "GET", path: "/api/shifty/payment-intents", handler: "routes/payment-intents/list.get" },

    { method: "POST", path: "/api/shifty/refunds", handler: "routes/refunds/create.post" },
    { method: "GET", path: "/api/shifty/refunds/:id", handler: "routes/refunds/get.get" },
    { method: "GET", path: "/api/shifty/refunds", handler: "routes/refunds/list.get" },
    { method: "POST", path: "/api/shifty/refunds/:id/retry", handler: "routes/refunds/retry.post" },

    { method: "GET", path: "/api/shifty/wallets/:ownerType/:ownerId", handler: "routes/wallets/get.get" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/recharge", handler: "routes/wallets/recharge.post" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-hold", handler: "routes/wallets/escrow-hold.post" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-release", handler: "routes/wallets/escrow-release.post" },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/payout", handler: "routes/wallets/payout.post" },

    { method: "GET", path: "/api/shifty/ledger/entries", handler: "routes/ledger/get.get" },
    { method: "GET", path: "/api/shifty/ledger/balance", handler: "routes/ledger/balance.get" },
    { method: "GET", path: "/api/shifty/ledger/reconcile", handler: "routes/ledger/reconcile.get" },

    { method: "POST", path: "/api/shifty/webhooks/:provider", handler: "routes/webhooks/provider.post" }
  ],
  middlewares: [
    { phase: "request", handler: "middlewares/auth.required", priority: 100 },
    { phase: "request", handler: "middlewares/tenant.resolve", priority: 90 },
    { phase: "request", handler: "middlewares/idempotency.check", priority: 80, match: { methods: ["POST"] } },
    { phase: "request", handler: "middlewares/space.resolve", priority: 70 }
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

async function loadRoutes() {
  const [
    { createPaymentIntent },
    { confirmPaymentIntent },
    { authorizePaymentIntent },
    { capturePaymentIntent },
    { cancelPaymentIntent },
    { getPaymentIntent },
    { listPaymentIntents },
    { createRefund },
    { getRefund },
    { listRefunds },
    { retryRefund },
    { getWallet },
    { rechargeWallet },
    { escrowHold },
    { escrowRelease },
    { payout },
    { listLedgerEntries },
    { getWalletBalance },
    { reconcileLedger },
    { providerWebhook },
  ] = await Promise.all([
    import("./routes/payment-intents/create.post.js"),
    import("./routes/payment-intents/confirm.post.js"),
    import("./routes/payment-intents/authorize.post.js"),
    import("./routes/payment-intents/capture.post.js"),
    import("./routes/payment-intents/cancel.post.js"),
    import("./routes/payment-intents/get.get.js"),
    import("./routes/payment-intents/list.get.js"),
    import("./routes/refunds/create.post.js"),
    import("./routes/refunds/get.get.js"),
    import("./routes/refunds/list.get.js"),
    import("./routes/refunds/retry.post.js"),
    import("./routes/wallets/get.get.js"),
    import("./routes/wallets/recharge.post.js"),
    import("./routes/wallets/escrow-hold.post.js"),
    import("./routes/wallets/escrow-release.post.js"),
    import("./routes/wallets/payout.post.js"),
    import("./routes/ledger/get.get.js"),
    import("./routes/ledger/balance.get.js"),
    import("./routes/ledger/reconcile.get.js"),
    import("./routes/webhooks/provider.post.js"),
  ]);

  return [
    { method: "POST", path: "/api/shifty/payment-intents", handler: createPaymentIntent },
    { method: "POST", path: "/api/shifty/payment-intents/:id/confirm", handler: confirmPaymentIntent },
    { method: "POST", path: "/api/shifty/payment-intents/:id/authorize", handler: authorizePaymentIntent },
    { method: "POST", path: "/api/shifty/payment-intents/:id/capture", handler: capturePaymentIntent },
    { method: "POST", path: "/api/shifty/payment-intents/:id/cancel", handler: cancelPaymentIntent },
    { method: "GET", path: "/api/shifty/payment-intents/:id", handler: getPaymentIntent },
    { method: "GET", path: "/api/shifty/payment-intents", handler: listPaymentIntents },

    { method: "POST", path: "/api/shifty/refunds", handler: createRefund },
    { method: "GET", path: "/api/shifty/refunds/:id", handler: getRefund },
    { method: "GET", path: "/api/shifty/refunds", handler: listRefunds },
    { method: "POST", path: "/api/shifty/refunds/:id/retry", handler: retryRefund },

    { method: "GET", path: "/api/shifty/wallets/:ownerType/:ownerId", handler: getWallet },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/recharge", handler: rechargeWallet },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-hold", handler: escrowHold },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/escrow-release", handler: escrowRelease },
    { method: "POST", path: "/api/shifty/wallets/:ownerType/:ownerId/payout", handler: payout },

    { method: "GET", path: "/api/shifty/ledger/entries", handler: listLedgerEntries },
    { method: "GET", path: "/api/shifty/ledger/balance", handler: getWalletBalance },
    { method: "GET", path: "/api/shifty/ledger/reconcile", handler: reconcileLedger },

    { method: "POST", path: "/api/shifty/webhooks/:provider", handler: providerWebhook },
  ];
}

async function loadMiddlewares() {
  const [
    { authRequired },
    { tenantResolve },
    { idempotencyCheck },
    { spaceResolve },
  ] = await Promise.all([
    import("./middlewares/auth.required.js"),
    import("./middlewares/tenant.resolve.js"),
    import("./middlewares/idempotency.check.js"),
    import("./middlewares/space.resolve.js"),
  ]);

  return [
    {
      phase: "request",
      handler: authRequired,
      priority: 100,
    },
    {
      phase: "request",
      handler: tenantResolve,
      priority: 90,
    },
    {
      phase: "request",
      handler: idempotencyCheck,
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
  const db =
    container.get<DatabasePort>("databasePort") ??
    container.get<DatabasePort>("db");

  const paymentIntents = db
    ? new OrmPaymentIntentRepository(db)
    : new InMemoryPaymentIntentRepository();
  const refunds = db
    ? new OrmRefundRepository(db)
    : new InMemoryRefundRepository();
  const wallets = db
    ? new OrmWalletRepository(db)
    : new InMemoryWalletRepository();
  const escrowHolds = db
    ? new OrmEscrowHoldRepository(db)
    : new InMemoryEscrowHoldRepository();
  const payouts = db
    ? new OrmPayoutRepository(db)
    : new InMemoryPayoutRepository();
  const webhookEvents = db
    ? new OrmWebhookEventRepository(db)
    : new InMemoryWebhookEventRepository();
  const financialEntries = db
    ? new OrmFinancialEntryRepository(db)
    : new InMemoryFinancialEntryRepository();

  container.set("shifty.config", config);
  container.set("shifty.idempotencyStore", new InMemoryIdempotencyStore());
  container.set("shifty.paymentIntents", paymentIntents);
  container.set("shifty.refunds", refunds);
  container.set("shifty.wallets", wallets);
  container.set("shifty.escrowHolds", escrowHolds);
  container.set("shifty.payouts", payouts);
  container.set("shifty.webhookEvents", webhookEvents);
  container.set("shifty.financialEntries", financialEntries);
  container.set("shifty.eventBus", new InMemoryEventBus());

  context.logger?.debug("[shifty] BAC initialized", {
    defaultProvider: config.defaultProvider,
    supportedProviders: config.supportedProviders,
    defaultCommissionRateBps: config.defaultCommissionRateBps,
    escrowEnabled: config.escrowEnabled,
  });
}

async function shutdown() {
  // Cleanup if needed
}

export const BacRuntimeDescriptor = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  shutdown,
};