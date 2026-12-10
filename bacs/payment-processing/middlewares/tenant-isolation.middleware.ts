/**
 * Tenant Isolation Middleware — Extracts tenant ID from headers and scopes all
 * subsequent operations to that tenant, preventing cross-tenant data access.
 */

import type { IncomingMessage } from "node:http";
import type { MiddlewareRegistration } from "@mosaix/contracts/bac";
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
): Promise<boolean> {
  // Extract tenant ID from header (default header configured)
  const config = context.container?.get<PaymentProcessingConfig>("payment-processing.config");
  const tenantHeader = config?.tenantHeader || "x-tenant-id";

  const tenantId = req.headers[tenantHeader.toLowerCase()] as string | undefined;

  if (!tenantId) {
    context.logger?.warn?.("[payment-processing] Tenant ID missing from headers", {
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
