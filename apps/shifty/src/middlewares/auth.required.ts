/**
 * Shifty BAC — Auth Required Middleware
 * Validates JWT token and extracts claims into context.
 */

import type { MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function authRequired(req: any, res: any, parsedUrl: any, context: any): Promise<boolean> {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    context.logger?.warn("[shifty] Missing or invalid Authorization header");
    return false; // Request rejected, handler will send 401
  }

  const token = authHeader.slice(7);
  
  try {
    // In a real implementation, verify JWT with @mosaix/auth
    // For now, decode payload (assuming valid format for testing)
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64));
    
    // Validate required claims
    if (!payload.sub || !payload.tenant_id || !payload.exp) {
      context.logger?.warn("[shifty] JWT missing required claims");
      return false;
    }
    
    if (payload.exp * 1000 < Date.now()) {
      context.logger?.warn("[shifty] JWT expired");
      return false;
    }
    
    // Populate context with auth info
    context.auth = {
      userId: payload.sub,
      tenantId: payload.tenant_id,
      spaceId: payload.space_id,
      permissions: payload.permissions || [],
      roles: payload.roles || [],
    };
    
    context.logger?.debug("[shifty] Auth validated", { userId: payload.sub, tenantId: payload.tenant_id });
    return true;
  } catch (err) {
    context.logger?.warn("[shifty] JWT validation failed", { error: err });
    return false;
  }
}

export const authRequiredRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "middlewares/auth.required",
  priority: 100,
};