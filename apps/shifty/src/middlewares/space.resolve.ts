/**
 * Shifty BAC — Space Resolve Middleware
 * Extracts spaceId from X-Space-Id header and validates membership.
 */

import type { MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function spaceResolve(req: any, res: any, parsedUrl: any, context: any): Promise<boolean> {
  // Space ID is optional - extract from header if present
  const spaceId = req.headers["x-space-id"];
  
  if (spaceId) {
    // Validate space belongs to tenant (would query DB in real implementation)
    const tenantId = context.tenantId;
    
    if (!tenantId) {
      context.logger?.warn("[shifty] Space header provided but tenant not resolved");
      return false;
    }
    
    // In real implementation: const space = await db.spaces.findById(spaceId);
    // For now, assume valid if tenant matches
    const space = { id: spaceId, tenantId, name: "Test Space" };
    
    if (!space || space.tenantId !== tenantId) {
      context.logger?.warn("[shifty] Space not found or not in tenant", { spaceId, tenantId });
      return false;
    }
    
    context.space = space;
    context.spaceId = spaceId;
    
    context.logger?.debug("[shifty] Space resolved", { spaceId, tenantId });
  }
  
  // Space is optional - continue even if not provided
  return true;
}

export const spaceResolveRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "middlewares/space.resolve",
  priority: 70,
};