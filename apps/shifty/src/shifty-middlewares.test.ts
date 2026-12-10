/**
 * Shifty — explicit rejection tests (Phase 2 adapter, lot b).
 *
 * The presentation middlewares now refuse through the additive
 * `LoadedMiddlewareRejection` shape (`{ continue: false, status }`) that
 * the api-runtime adapter converts into terminal responses, instead of
 * the former invisible bare `false`. Covers: Bearer-less auth on a regular
 * path (401), the EXACT webhook-path bypass (signature stays in the route
 * handler), neighbouring paths that must NOT bypass, missing idempotency
 * key (400) and tenant resolution without auth (401).
 */
import { describe, expect, it } from "vitest";
import { JwtService } from "@mosaix/auth";
import { createAuthRequiredMiddleware } from "./presentation/middlewares/auth.required.js";
import { createIdempotencyCheckMiddleware } from "./presentation/middlewares/idempotency.check.js";
import { tenantResolve } from "./presentation/middlewares/tenant.resolve.js";
import type { ShiftyServices } from "./application/shifty-services.js";
import type { ShiftyHttpRequest, ShiftyRequestContext } from "./presentation/http/http-context.js";

const jwt = new JwtService({ secret: "shifty-test-secret-at-least-16-chars" });

function reqWithHeaders(headers: Record<string, string> = {}): ShiftyHttpRequest {
  async function* gen(): AsyncGenerator<Buffer> {
    yield Buffer.from("");
  }
  return Object.assign(gen(), { headers }) as ShiftyHttpRequest;
}

function freshContext(): ShiftyRequestContext {
  return { logger: { debug: () => undefined, info: () => undefined, warn: () => undefined } };
}

const authRequired = createAuthRequiredMiddleware({
  verifyRawToken: (raw) => jwt.verifyRaw(raw),
});

describe("shifty auth.required — explicit 401 rejection", () => {
  it("no Bearer on /api/shifty/... rejects with { continue: false, status: 401 }", async () => {
    const result = await authRequired(
      reqWithHeaders(),
      undefined,
      { pathname: "/api/shifty/payment-intents" },
      freshContext(),
    );
    expect(result).toEqual({ continue: false, status: 401 });
  });

  it("exact webhook path bypasses Bearer (signature verified in the route handler)", async () => {
    const result = await authRequired(
      reqWithHeaders(),
      undefined,
      { pathname: "/api/shifty/webhooks/stripe" },
      freshContext(),
    );
    expect(result).toBe(true);
  });

  it.each([
    "/api/shifty/webhooksXYZ",
    "/api/shifty/webhooks",
    "/api/shifty/webhooks/stripe/extra",
  ])("non-exact webhook path %s still requires Bearer (401)", async (pathname) => {
    const result = await authRequired(reqWithHeaders(), undefined, { pathname }, freshContext());
    expect(result).toEqual({ continue: false, status: 401 });
  });
});

describe("shifty tenant.resolve / idempotency.check — explicit rejections", () => {
  it("tenant.resolve without auth rejects with { continue: false, status: 401 }", async () => {
    const result = await tenantResolve(reqWithHeaders(), undefined, { pathname: "/x" }, freshContext());
    expect(result).toEqual({ continue: false, status: 401 });
  });

  it("idempotency.check without key rejects with { continue: false, status: 400 }", async () => {
    const getServices = () =>
      ({
        idempotencyStore: {
          has: async () => false,
          get: async () => undefined,
          set: async () => undefined,
        },
      }) as unknown as ShiftyServices;
    const idempotencyCheck = createIdempotencyCheckMiddleware(getServices);

    const result = await idempotencyCheck(reqWithHeaders(), undefined, { pathname: "/x" }, freshContext());
    expect(result).toEqual({ continue: false, status: 400 });
  });
});
