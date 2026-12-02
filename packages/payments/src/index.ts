/**
 * @mosaix/payments — MosaiX Payments Package
 *
 * Core payment service for booking, spaces, commerce, and plugin marketplace domains.
 * Provides payment intent management, authorization, capture, cancellation,
 * and refunds with built-in idempotency and security.
 */

export * from "./booking/index.js";
export * from "./space/index.js";
export {
  PluginPaymentService,
  createPluginPaymentService,
  DEFAULT_PLUGIN_PAYMENT_CONFIG,
  DEFAULT_PLUGIN_REVENUE_SHARE,
  DEFAULT_PLUGIN_MARKETPLACE_LIMITS,
  DEFAULT_PLUGIN_PAYMENT_SECURITY_CONFIG,
  PLUGIN_PAYMENT_HMAC_ALGORITHM,
  PLUGIN_PAYMENT_MAX_CLOCK_SKEW_MS,
  canonicalizePluginPaymentPayload,
} from "./plugin/plugin-payment-service.js";
export type * from "./plugin/plugin-payment-ports.js";