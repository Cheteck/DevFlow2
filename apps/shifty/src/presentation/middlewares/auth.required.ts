/**
 * Shifty BAC — Auth Required Middleware (presentation layer).
 *
 * Verifies the Bearer JWT through the injected `TokenVerifierPort`
 * (production: `@mosaix/auth` `JwtService.verifyRaw`, HMAC-SHA256
 * signature + expiry). This replaces the former unverified
 * base64-decode of the payload — forged/unsigned tokens are now
 * rejected (intended security behavior change).
 */
import type { MiddlewareRegistration } from "@mosaix/contracts/bac";
import type { TokenVerifierPort } from "../../application/ports/token-verifier.port.js";
import { headerValue, type ShiftyMiddlewareHandler } from "../http/http-context.js";

export function createAuthRequiredMiddleware(verifier: TokenVerifierPort): ShiftyMiddlewareHandler {
  return async (req, _res, _parsedUrl, context) => {
    const authHeader = headerValue(req, "authorization");
    if (!authHeader.startsWith("Bearer ")) {
      context.logger?.warn("[shifty] Missing or invalid Authorization header");
      return false;
    }

    const claims = verifier.verifyRawToken(authHeader.slice(7));
    if (!claims || !claims.sub || !(claims.tenantId || claims.tenant_id)) {
      context.logger?.warn("[shifty] JWT verification failed or missing required claims");
      return false;
    }

    const tenantId = claims.tenantId || (claims.tenant_id as string);
    context.auth = {
      userId: claims.sub,
      tenantId,
      spaceId: claims.space_id ?? null,
      permissions: claims.permissions ?? [],
      roles: claims.roles ?? [],
    };
    context.logger?.debug("[shifty] Auth validated", { userId: claims.sub, tenantId });
    return true;
  };
}

export const authRequiredRegistration: MiddlewareRegistration = {
  phase: "request",
  handler: "presentation/middlewares/auth.required",
  priority: 100,
};
