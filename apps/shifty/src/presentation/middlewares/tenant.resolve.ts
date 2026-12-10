/**
 * Shifty BAC — Tenant Resolve Middleware (presentation layer).
 *
 * Resolves the tenant solely from the verified auth claims populated
 * by `auth.required` (no fabricated tenant object: the former
 * `{ id, status: "active", name: "Test Tenant" }` stub is gone —
 * intended behavior change, `context.tenant` now carries only the
 * verified id).
 */
import type { MiddlewareRegistration } from "@mosaix/contracts/bac";
import type { ShiftyMiddlewareHandler } from "../http/http-context.js";

export const tenantResolve: ShiftyMiddlewareHandler = async (_req, _res, _parsedUrl, context) => {
  const tenantId = context.auth?.tenantId;
  if (!tenantId) {
    context.logger?.warn("[shifty] Tenant ID not found in auth context");
    return { continue: false, status: 401 };
  }

  context.tenant = { id: tenantId };
  context.tenantId = tenantId;
  context.logger?.debug("[shifty] Tenant resolved", { tenantId });
  return true;
};

export const tenantResolveRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "presentation/middlewares/tenant.resolve",
  priority: 90,
};
