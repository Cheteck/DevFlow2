/**
 * Shifty BAC — Tenant Resolve Middleware
 * Extracts tenantId from auth context and validates tenant exists.
 */

import type { MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function tenantResolve(req: any, res: any, parsedUrl: any, context: any): Promise<boolean> {
  // Tenant ID should be available from auth middleware
  const tenantId = context.auth?.tenantId;
  
  if (!tenantId) {
    context.logger?.warn("[shifty] Tenant ID not found in auth context");
    return false;
  }
  
  // Validate tenant exists and is active (would query DB in real implementation)
  const container = context.container;
  if (container) {
    // In real implementation: const tenant = await db.tenants.findById(tenantId);
    // For now, assume valid
    const tenant = { id: tenantId, status: "active", name: "Test Tenant" };
    
    if (!tenant || tenant.status !== "active") {
      context.logger?.warn("[shifty] Tenant not found or inactive", { tenantId });
      return false;
    }
    
    context.tenant = tenant;
  }
  
  // Store tenantId in context for downstream use
  context.tenantId = tenantId;
  
  context.logger?.debug("[shifty] Tenant resolved", { tenantId });
  return true;
}

export const tenantResolveRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "middlewares/tenant.resolve",
  priority: 90,
};