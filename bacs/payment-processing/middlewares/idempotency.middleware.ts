/**
 * Idempotency Middleware — Validates and extracts idempotency key from requests
 * Runs before payment receipt/refund handlers to prevent duplicate processing.
 */

import type { MiddlewareHandler, MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function idempotencyMiddleware(
  req: any,
  res: any,
  parsedUrl: any,
  context: any
): Promise<boolean> {
  const config = context.container?.get("payment-processing.config");
  const idempotencyHeader = config?.idempotencyKeyHeader || "x-idempotency-key";

  // Extract idempotency key from header
  const idempotencyKey = req.headers[idempotencyHeader.toLowerCase()];

  if (!idempotencyKey) {
    // Allow request to proceed but handler will generate its own key
    // This is by design - the handler creates a fallback key from orderId+amount
    context.logger?.debug("[payment-processing] No idempotency key provided, handler will generate fallback");
  }

  // Store in context for handler to use
  context.idempotencyKey = idempotencyKey;

  // Continue to next middleware/handler
  return true;
}

export const idempotencyMiddlewareRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "middlewares/idempotency.middleware",
  priority: 100,
  match: {
    paths: ["/api/payments/receipt", "/api/payments/refund"],
    methods: ["POST"]
  }
};