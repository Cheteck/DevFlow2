/**
 * Shifty BAC — Idempotency Check Middleware
 * Validates and extracts idempotency key from requests.
 * Prevents duplicate processing of mutating operations.
 */

import type { MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function idempotencyCheck(req: any, res: any, parsedUrl: any, context: any): Promise<boolean> {
  const config = context.container?.get("shifty.config");
  const idempotencyHeader = config?.idempotencyKeyTtlDays ? "idempotency-key" : "idempotency-key"; // Default header
  
  // Extract idempotency key from header
  const idempotencyKey = req.headers[idempotencyHeader.toLowerCase()];
  
  if (!idempotencyKey) {
    context.logger?.warn("[shifty] Missing Idempotency-Key header on mutating endpoint");
    return false; // Request rejected, handler will send 400
  }
  
  // Store in context for handler to use
  context.idempotencyKey = idempotencyKey;
  
  // Check if key was already processed (in-memory store, would be Redis/DB in production)
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  if (idempotencyStore && await idempotencyStore.has(idempotencyKey)) {
    const cached = await idempotencyStore.get(idempotencyKey);
    context.logger?.info("[shifty] Idempotency key replay detected", { idempotencyKey });
    context.idempotencyReplay = true;
    context.cachedResponse = cached.result;
    return true; // Continue to handler which will return cached response
  }
  
  context.logger?.debug("[shifty] Idempotency key validated", { idempotencyKey });
  return true;
}

export const idempotencyCheckRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "middlewares/idempotency.check",
  priority: 80,
  match: {
    methods: ["POST"],
  },
};