/**
 * payment-processing — BacRuntimeDescriptor loader
 * Autonomous BAC for payment receipt and refund processing with idempotency and tenant isolation.
 */

import type { BacRuntimeDescriptor, BacInitContext } from "@mosaix/contracts/bac";
import { z } from "zod";

export const manifest = {
  id: "payment-processing",
  version: "1.0.0",
  displayName: "Payment Processing",
  description: "Service de traitement des paiements (réception commande, remboursements) avec idempotence et isolation tenant",
  routes: [
    {
      method: "POST",
      path: "/api/payments/receipt",
      handler: "routes/receipt.post",
      metadata: {
        summary: "Enregistrer la réception d'un paiement pour une commande",
        tags: ["payments", "orders"],
        authRequired: true,
        rateLimit: { requests: 100, windowMs: 60000 }
      }
    },
    {
      method: "POST",
      path: "/api/payments/refund",
      handler: "routes/refund.post",
      metadata: {
        summary: "Traiter un remboursement pour une commande",
        tags: ["payments", "orders"],
        authRequired: true,
        rateLimit: { requests: 50, windowMs: 60000 }
      }
    },
    {
      method: "GET",
      path: "/api/payments/:orderId",
      handler: "routes/payment-status.get",
      metadata: {
        summary: "Récupérer le statut de paiement d'une commande",
        tags: ["payments", "orders"],
        authRequired: true
      }
    },
    {
      method: "POST",
      path: "/api/payments/webhook",
      handler: "routes/webhook.post",
      metadata: {
        summary: "Webhook de notification PSP (Stripe, SATIM, etc.)",
        tags: ["payments", "webhook"],
        authRequired: false,
        rateLimit: { requests: 200, windowMs: 60000 }
      }
    }
  ],
  middlewares: [
    {
      phase: "request",
      handler: "middlewares/idempotency.middleware",
      priority: 100,
      match: {
        paths: ["/api/payments/receipt", "/api/payments/refund"],
        methods: ["POST"]
      }
    },
    {
      phase: "request",
      handler: "middlewares/tenant-isolation.middleware",
      priority: 50
    }
  ],
  dependencies: ["commerce"],
  provides: ["payment-processing", "payment-api"],
  configSchema: z.object({
    pspProvider: z.enum(["stripe", "satim", "adyen", "mollie"]).default("stripe"),
    webhookSecret: z.string(),
    defaultCurrency: z.string().default("EUR"),
    idempotencyKeyHeader: z.string().default("x-idempotency-key"),
    tenantHeader: z.string().default("x-tenant-id")
  }),
  configDefaults: {
    pspProvider: "stripe",
    defaultCurrency: "EUR",
    idempotencyKeyHeader: "x-idempotency-key",
    tenantHeader: "x-tenant-id"
  }
};

async function loadRoutes() {
  const [{ receiptPost }, { refundPost }, { paymentStatusGet }, { webhookPost }] = await Promise.all([
    import("./routes/receipt.post.js"),
    import("./routes/refund.post.js"),
    import("./routes/payment-status.get.js"),
    import("./routes/webhook.post.js"),
  ]);
  return [
    { method: "POST", path: "/api/payments/receipt", handler: receiptPost },
    { method: "POST", path: "/api/payments/refund", handler: refundPost },
    { method: "GET", path: "/api/payments/:orderId", handler: paymentStatusGet },
    { method: "POST", path: "/api/payments/webhook", handler: webhookPost },
  ];
}

async function loadMiddlewares() {
  const [{ idempotencyMiddleware }, { tenantIsolationMiddleware }] = await Promise.all([
    import("./middlewares/idempotency.middleware.js"),
    import("./middlewares/tenant-isolation.middleware.js"),
  ]);
  return [
    {
      phase: "request",
      handler: idempotencyMiddleware,
      priority: 100,
      match: {
        paths: ["/api/payments/receipt", "/api/payments/refund"],
        methods: ["POST"]
      }
    },
    {
      phase: "request",
      handler: tenantIsolationMiddleware,
      priority: 50
    }
  ];
}

async function initialize(context: BacInitContext) {
  const config = context.config;
  const container = context.container;
  
  // Register payment processing services in container
  container.set("payment-processing.config", config);
  container.set("payment-processing.idempotencyStore", new Map<string, { processedAt: Date; result: unknown }>());
  container.set("payment-processing.transactionLog", []);
  
  context.logger?.debug("[payment-processing] BAC initialized", {
    pspProvider: config.pspProvider,
    defaultCurrency: config.defaultCurrency
  });
}

async function shutdown() {
  // Cleanup if needed
}

export const BacRuntimeDescriptor: BacRuntimeDescriptor = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  shutdown,
};