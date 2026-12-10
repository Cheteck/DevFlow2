/**
 * payment-processing — BacRuntimeDescriptor loader
 * Autonomous BAC for payment receipt and refund processing with idempotency and tenant isolation.
 *
 * ⚠️ VOLATILE in-memory persistence — dev/test only, NOT acceptable for
 * financial data in production. The domain ports are implemented by explicit
 * volatile in-memory adapters (`src/infrastructure/in-memory-*.ts`, composed
 * in `src/infrastructure/payment-processing-composition.ts`): all payments,
 * refunds, journal entries and idempotency keys are lost on restart. The
 * Postgres repositories were removed as dead code on 2026-12-09 (zero
 * production consumers — the routes never used them; `migrations.ts` remains
 * as a registered migration artifact, git history retains the repositories).
 * Reactivation path: a future explicit migration implementing the domain
 * ports on `@mosaix/orm` — never an implicit Postgres switch.
 */

import type {
  BacRuntimeDescriptor as BacRuntimeDescriptorType,
  BacInitContext,
  BacManifest,
  LoadedMiddlewareRegistration,
  LoadedRouteRegistration,
} from "@mosaix/contracts/bac";
import { z } from "zod";
import type { PaymentProcessingConfig } from "./src/application/ports.js";
import { configurePaymentProcessing } from "./src/infrastructure/payment-processing-composition.js";

export const manifest: BacManifest = {
  id: "payment-processing",
  version: "1.0.0",
  displayName: "Payment Processing",
  description: "Service de traitement des paiements (réception commande, remboursements) avec idempotence et isolation tenant",
  routes: [
    {
      method: "POST",
      path: "/api/payments/receipt",
      handler: "src/presentation/http/receipt.post",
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
      handler: "src/presentation/http/refund.post",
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
      handler: "src/presentation/http/payment-status.get",
      metadata: {
        summary: "Récupérer le statut de paiement d'une commande",
        tags: ["payments", "orders"],
        authRequired: true
      }
    },
    {
      method: "POST",
      path: "/api/payments/webhook",
      handler: "src/presentation/http/webhook.post",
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

async function loadRoutes(): Promise<readonly LoadedRouteRegistration[]> {
  const [{ receiptPost }, { refundPost }, { paymentStatusGet }, { webhookPost }] = await Promise.all([
    import("./src/presentation/http/receipt.post.js"),
    import("./src/presentation/http/refund.post.js"),
    import("./src/presentation/http/payment-status.get.js"),
    import("./src/presentation/http/webhook.post.js"),
  ]);
  return [
    { method: "POST", path: "/api/payments/receipt", handler: receiptPost },
    { method: "POST", path: "/api/payments/refund", handler: refundPost },
    { method: "GET", path: "/api/payments/:orderId", handler: paymentStatusGet },
    { method: "POST", path: "/api/payments/webhook", handler: webhookPost },
  ];
}

async function loadMiddlewares(): Promise<readonly LoadedMiddlewareRegistration[]> {
  const [{ idempotencyMiddleware }, { tenantIsolationMiddleware }] = await Promise.all([
    import("./middlewares/idempotency.middleware.js"),
    import("./middlewares/tenant-isolation.middleware.js"),
  ]);
  return [
    {
      phase: "request",
      invocation: "route-shaped",
      handler: idempotencyMiddleware,
      priority: 100,
      match: {
        paths: ["/api/payments/receipt", "/api/payments/refund"],
        methods: ["POST"]
      }
    },
    {
      phase: "request",
      invocation: "route-shaped",
      handler: tenantIsolationMiddleware,
      priority: 50
    }
  ];
}

async function initialize(context: BacInitContext) {
  const container = context.container;

  // Typed extraction of the BAC config fields actually consumed (no invented
  // defaults: a missing field stays undefined, as before).
  const rawConfig = context.config;
  const config: PaymentProcessingConfig = {
    pspProvider: typeof rawConfig.pspProvider === "string" ? rawConfig.pspProvider : undefined,
    webhookSecret: typeof rawConfig.webhookSecret === "string" ? rawConfig.webhookSecret : undefined,
    defaultCurrency: typeof rawConfig.defaultCurrency === "string" ? rawConfig.defaultCurrency : undefined,
    idempotencyKeyHeader: typeof rawConfig.idempotencyKeyHeader === "string" ? rawConfig.idempotencyKeyHeader : undefined,
    tenantHeader: typeof rawConfig.tenantHeader === "string" ? rawConfig.tenantHeader : undefined,
  };

  // Configure the explicit volatile in-memory composition (see header warning).
  // The former container Map/array stores are gone: state lives behind the
  // domain ports. The config entry remains for the BAC middlewares.
  configurePaymentProcessing(config);
  container.set("payment-processing.config", config);

  context.logger?.debug("[payment-processing] BAC initialized", {
    pspProvider: config.pspProvider,
    defaultCurrency: config.defaultCurrency
  });
}

async function shutdown() {
  // Cleanup if needed
}

export const BacRuntimeDescriptor: BacRuntimeDescriptorType = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  shutdown,
};