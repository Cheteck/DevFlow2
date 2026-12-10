/**
 * Shifty BAC — Idempotency Check Middleware (presentation layer).
 * Extracts the `idempotency-key` header and flags replays from the
 * injected idempotency store (loader composition).
 */
import type { MiddlewareRegistration } from "@mosaix/contracts/bac";
import type { ShiftyServicesResolver } from "../../application/shifty-services.js";
import { headerValue, type ShiftyMiddlewareHandler } from "../http/http-context.js";

export function createIdempotencyCheckMiddleware(getServices: ShiftyServicesResolver): ShiftyMiddlewareHandler {
  return async (req, _res, _parsedUrl, context) => {
    const idempotencyKey = headerValue(req, "idempotency-key");
    if (!idempotencyKey) {
      context.logger?.warn("[shifty] Missing Idempotency-Key header on mutating endpoint");
      return { continue: false, status: 400 };
    }

    context.idempotencyKey = idempotencyKey;

    const store = getServices().idempotencyStore;
    if (await store.has(idempotencyKey)) {
      const cached = await store.get(idempotencyKey);
      context.logger?.info("[shifty] Idempotency key replay detected", { idempotencyKey });
      context.idempotencyReplay = true;
      context.cachedResponse = cached?.result;
      return true;
    }

    context.logger?.debug("[shifty] Idempotency key validated", { idempotencyKey });
    return true;
  };
}

export const idempotencyCheckRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "presentation/middlewares/idempotency.check",
  priority: 80,
  match: {
    methods: ["POST"],
  },
};
