/**
 * Idempotency Middleware — Validates and extracts idempotency key from requests
 * Runs before payment receipt/refund handlers to prevent duplicate processing.
 */

import type { IncomingMessage } from "node:http";
import type { MiddlewareRegistration } from "@mosaix/contracts/bac";
import type { BacContainer } from "@mosaix/contracts/bac";
import type { PaymentLogger, PaymentProcessingConfig } from "../src/application/ports.js";

interface IdempotencyMiddlewareContext {
  container?: BacContainer;
  logger?: PaymentLogger;
  idempotencyKey?: string;
}

export async function idempotencyMiddleware(
  req: IncomingMessage,
  _res: unknown,
  _parsedUrl: unknown,
  context: IdempotencyMiddlewareContext
): Promise<boolean> {
  const config = context.container?.get<PaymentProcessingConfig>("payment-processing.config");
  const idempotencyHeader = config?.idempotencyKeyHeader || "x-idempotency-key";

  // Extract idempotency key from header
  const idempotencyKey = req.headers[idempotencyHeader.toLowerCase()] as string | undefined;

  if (!idempotencyKey) {
    // Allow request to proceed but handler will generate its own key
    // This is by design - the handler creates a fallback key from orderId+amount
    context.logger?.debug?.("[payment-processing] No idempotency key provided, handler will generate fallback");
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
