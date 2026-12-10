/**
 * Idempotency Middleware — Validates and extracts idempotency key from requests
 * Runs before payment receipt/refund handlers to prevent duplicate processing.
 */

import type { IncomingMessage } from "node:http";
import type { LoadedMiddlewareRejection, MiddlewareRegistration } from "@mosaix/contracts/bac";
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
): Promise<boolean | LoadedMiddlewareRejection> {
  const config = context.container?.get<PaymentProcessingConfig>("payment-processing.config");
  const idempotencyHeader = config?.idempotencyKeyHeader || "x-idempotency-key";

  // Extract idempotency key from header. Node types a header value as
  // string | string[] | undefined: anything other than a non-blank string
  // (absent, empty/whitespace, or duplicated/array) is invalid here.
  const rawKey = req.headers[idempotencyHeader.toLowerCase()];
  const idempotencyKey = typeof rawKey === "string" && rawKey.trim() !== "" ? rawKey : undefined;

  if (idempotencyKey === undefined) {
    // Explicit typed rejection (Phase 2b): the api-runtime adapter turns
    // this into a terminal 400 application/problem+json response. No body
    // is carried, so the adapter synthesizes the about:blank problem.
    context.logger?.warn?.("[payment-processing] Missing or invalid idempotency key header", {
      header: idempotencyHeader.toLowerCase(),
    });
    return { continue: false, status: 400 };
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
