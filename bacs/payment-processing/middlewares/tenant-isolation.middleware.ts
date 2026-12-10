/**
 * Tenant Isolation Middleware — Extracts tenant ID from headers and scopes all
 * subsequent operations to that tenant, preventing cross-tenant data access.
 */

import type { IncomingMessage } from "node:http";
import type { LoadedMiddlewareRejection, MiddlewareRegistration } from "@mosaix/contracts/bac";
import type { BacContainer } from "@mosaix/contracts/bac";
import type { PaymentLogger, PaymentProcessingConfig } from "../src/application/ports.js";

interface TenantIsolationMiddlewareContext {
  container?: BacContainer;
  logger?: PaymentLogger;
  tenantId?: string;
}

export async function tenantIsolationMiddleware(
  req: IncomingMessage,
  _res: unknown,
  _parsedUrl: unknown,
  context: TenantIsolationMiddlewareContext
): Promise<boolean | LoadedMiddlewareRejection> {
  // Extract tenant ID from header (default header configured)
  const config = context.container?.get<PaymentProcessingConfig>("payment-processing.config");
  const tenantHeader = config?.tenantHeader || "x-tenant-id";

  // Node types a header value as string | string[] | undefined: anything
  // other than a non-blank string (absent, empty/whitespace, or
  // duplicated/array) does not identify a tenant.
  const rawTenantId = req.headers[tenantHeader.toLowerCase()];
  const tenantId = typeof rawTenantId === "string" && rawTenantId.trim() !== "" ? rawTenantId : undefined;

  if (tenantId === undefined) {
    context.logger?.warn?.("[payment-processing] Tenant ID missing from headers", {
      availableHeaders: Object.keys(req.headers)
    });
    // Explicit typed rejection (Phase 2b): the api-runtime adapter turns
    // this into a terminal 403 application/problem+json response. No body
    // is carried, so the adapter synthesizes the about:blank problem.
    return { continue: false, status: 403 };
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
