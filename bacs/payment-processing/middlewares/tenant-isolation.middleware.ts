/**
 * Tenant Isolation Middleware — Extracts tenant ID from headers and scopes all
 * subsequent operations to that tenant, preventing cross-tenant data access.
 */

import type { MiddlewareHandler, MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function tenantIsolationMiddleware(
  req: any,
  res: any,
  parsedUrl: any,
  context: any
): Promise<boolean> {
  // Extract tenant ID from header (default header configured)
  const config = context.container?.get("payment-processing.config");
  const tenantHeader = config?.tenantHeader || "x-tenant-id";

  const tenantId = req.headers[tenantHeader.toLowerCase()];

  if (!tenantId) {
    context.logger?.warn("[payment-processing] Tenant ID missing from headers", {
      availableHeaders: Object.keys(req.headers)
    });
    return false; // Request will be rejected by the handler
  }

  // Store tenant ID in context for downstream use
  context.tenantId = tenantId;

  // Continue to handler
  return true;
}

export const tenantIsolationMiddlewareRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "middlewares/tenant-isolation.middleware",
  priority: 50
};