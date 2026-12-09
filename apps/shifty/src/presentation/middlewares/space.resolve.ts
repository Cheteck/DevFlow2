/**
 * Shifty BAC — Space Resolve Middleware (presentation layer).
 * Extracts `x-space-id`; when present, the tenant must already be
 * resolved from verified claims. No fabricated space record is
 * created (former `{ id, tenantId, name: "Test Space" }` stub removed).
 */
import type { MiddlewareRegistration } from "@mosaix/contracts/bac";
import { headerValue, type ShiftyMiddlewareHandler } from "../http/http-context.js";

export const spaceResolve: ShiftyMiddlewareHandler = async (req, _res, _parsedUrl, context) => {
  const spaceId = headerValue(req, "x-space-id");
  if (!spaceId) {
    return true;
  }

  const tenantId = context.tenantId;
  if (!tenantId) {
    context.logger?.warn("[shifty] Space header provided but tenant not resolved");
    return false;
  }

  context.space = { id: spaceId, tenantId };
  context.spaceId = spaceId;
  context.logger?.debug("[shifty] Space resolved", { spaceId, tenantId });
  return true;
};

export const spaceResolveRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "presentation/middlewares/space.resolve",
  priority: 70,
};
