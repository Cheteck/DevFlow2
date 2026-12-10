/**
 * Shifty — verified-auth tests (Phase 2 security fix).
 *
 * Tokens are minted with the same helper the middleware verifies with
 * (`@mosaix/auth` JwtService, HS256). Forged unsigned tokens — accepted
 * by the former decode-only middleware — must now be rejected.
 */
import { describe, expect, it } from "vitest";
import { JwtService } from "@mosaix/auth";
import { createAuthRequiredMiddleware } from "./presentation/middlewares/auth.required.js";
import { tenantResolve } from "./presentation/middlewares/tenant.resolve.js";
import { spaceResolve } from "./presentation/middlewares/space.resolve.js";
import { computeCommission } from "./domain/commission.js";
import {
  applyRefundToIntent,
  canCapture,
  canRefund,
  maxRefundableInCents,
} from "./domain/payment-intent.rules.js";
import { applyEscrowRelease, escrowAvailableToRelease } from "./domain/escrow.rules.js";
import { buildCaptureEntries } from "./domain/ledger.js";
import type { PaymentIntent } from "./domain/payment-intent-repository.port.js";
import type { ShiftyHttpRequest, ShiftyRequestContext } from "./presentation/http/http-context.js";

const SECRET = "shifty-test-secret-at-least-16-chars";
const jwt = new JwtService({ secret: SECRET });

function reqWithAuthHeader(authorization?: string): ShiftyHttpRequest {
  async function* gen(): AsyncGenerator<Buffer> {
    yield Buffer.from("");
  }
  return Object.assign(gen(), {
    headers: authorization ? { authorization } : {},
  }) as ShiftyHttpRequest;
}

function freshContext(): ShiftyRequestContext {
  return { logger: { debug: () => undefined, info: () => undefined, warn: () => undefined } };
}

const middleware = createAuthRequiredMiddleware({
  verifyRawToken: (raw) => jwt.verifyRaw(raw),
});

describe("shifty auth.required — verified JWT", () => {
  it("accepts a properly signed token and populates auth claims", async () => {
    const token = jwt.sign({
      sub: "user-1",
      tenantId: "tenant-1",
      permissions: ["shifty:payment:read:tenant"],
      roles: ["member"],
    });
    const context = freshContext();

    const ok = await middleware(reqWithAuthHeader(`Bearer ${token}`), undefined, { pathname: "/api/shifty/payment-intents" }, context);

    expect(ok).toBe(true);
    expect(context.auth).toMatchObject({
      userId: "user-1",
      tenantId: "tenant-1",
      permissions: ["shifty:payment:read:tenant"],
      roles: ["member"],
    });
  });

  it("rejects an unsigned forged token (former decode-only behavior)", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({ sub: "attacker", tenantId: "tenant-1", exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url");
    const forged = `${header}.${payload}.`;
    const context = freshContext();

    const ok = await middleware(reqWithAuthHeader(`Bearer ${forged}`), undefined, { pathname: "/api/shifty/payment-intents" }, context);

    expect(ok).toEqual({ continue: false, status: 401 });
    expect(context.auth).toBeUndefined();
  });

  it("rejects a token signed with a different secret", async () => {
    const other = new JwtService({ secret: "another-secret-that-is-long-enough" });
    const token = other.sign({ sub: "user-1", tenantId: "tenant-1" });
    const context = freshContext();

    const ok = await middleware(reqWithAuthHeader(`Bearer ${token}`), undefined, { pathname: "/api/shifty/payment-intents" }, context);

    expect(ok).toEqual({ continue: false, status: 401 });
  });

  it("rejects an expired token and a missing Authorization header", async () => {
    const expired = jwt.sign({
      sub: "user-1",
      tenantId: "tenant-1",
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    expect(
      await middleware(reqWithAuthHeader(`Bearer ${expired}`), undefined, { pathname: "/x" }, freshContext()),
    ).toEqual({ continue: false, status: 401 });
    expect(await middleware(reqWithAuthHeader(), undefined, { pathname: "/x" }, freshContext())).toEqual({
      continue: false,
      status: 401,
    });
  });
});

describe("shifty tenant.resolve / space.resolve — from verified claims", () => {
  it("resolves tenant solely from verified auth claims (no fabricated record)", async () => {
    const context = freshContext();
    context.auth = { userId: "user-1", tenantId: "tenant-9", spaceId: null, permissions: [], roles: [] };

    expect(await tenantResolve(reqWithAuthHeader(), undefined, { pathname: "/x" }, context)).toBe(true);
    expect(context.tenantId).toBe("tenant-9");
    expect(context.tenant).toEqual({ id: "tenant-9" });
  });

  it("fails without verified auth claims", async () => {
    const context = freshContext();
    expect(await tenantResolve(reqWithAuthHeader(), undefined, { pathname: "/x" }, context)).toEqual({
      continue: false,
      status: 401,
    });
    expect(context.tenantId).toBeUndefined();
  });

  it("space.resolve requires a resolved tenant when the header is present", async () => {
    const noTenant = freshContext();
    async function* gen(): AsyncGenerator<Buffer> {
      yield Buffer.from("");
    }
    const req = Object.assign(gen(), { headers: { "x-space-id": "space-1" } }) as ShiftyHttpRequest;
    expect(await spaceResolve(req, undefined, { pathname: "/x" }, noTenant)).toBe(false);

    const withTenant = freshContext();
    withTenant.tenantId = "tenant-1";
    expect(await spaceResolve(req, undefined, { pathname: "/x" }, withTenant)).toBe(true);
    expect(withTenant.space).toEqual({ id: "space-1", tenantId: "tenant-1" });
    expect(withTenant.spaceId).toBe("space-1");
  });
});

describe("shifty domain rules (pure)", () => {
  const baseIntent: PaymentIntent = {
    id: "pi_1", referenceId: "o1", referenceType: "order", amountInCents: 10000, currency: "EUR",
    status: "succeeded", provider: "manual", providerPaymentId: null, providerData: null,
    idempotencyKey: null, amountReceivedInCents: 10000, amountRefundedInCents: 2500, metadata: {},
    tenantId: "t1", spaceId: null, userId: "u1",
    createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z",
    capturedAt: null, canceledAt: null,
  };

  it("commission: 500bps of 10000 = 500, net 9500; rounding matches Math.round", () => {
    expect(computeCommission(10000, 500)).toEqual({ commissionAmountInCents: 500, netAmountInCents: 9500 });
    expect(computeCommission(333, 500).commissionAmountInCents).toBe(Math.round(333 * 0.05));
    expect(computeCommission(10000, 0).commissionAmountInCents).toBe(0);
  });

  it("refund guards: max refundable and partially_refunded -> refunded transitions", () => {
    expect(canRefund(baseIntent)).toBe(true);
    expect(maxRefundableInCents(baseIntent)).toBe(7500);
    const partial = applyRefundToIntent(baseIntent, 1000, "2026-12-02T00:00:00.000Z");
    expect(partial.status).toBe("partially_refunded");
    expect(partial.amountRefundedInCents).toBe(3500);
    const full = applyRefundToIntent(baseIntent, 7500, "2026-12-02T00:00:00.000Z");
    expect(full.status).toBe("refunded");
    // original untouched (pure)
    expect(baseIntent.amountRefundedInCents).toBe(2500);
  });

  it("capture guard rejects terminal states", () => {
    expect(canCapture({ ...baseIntent, status: "processing" })).toBe(true);
    expect(canCapture({ ...baseIntent, status: "succeeded" })).toBe(false);
    expect(canCapture({ ...baseIntent, status: "canceled" })).toBe(false);
  });

  it("escrow release accounting: partial stays held, full releases", () => {
    const hold = {
      id: "esc_1", walletId: "wal-space:s1", amountInCents: 5000, currency: "EUR",
      referenceType: "order", referenceId: "o1", status: "held" as const,
      createdAt: "2026-12-01T10:00:00.000Z", releasedAt: null, releasedAmountInCents: 1000,
      tenantId: "t1", spaceId: "s1",
    };
    expect(escrowAvailableToRelease(hold)).toBe(4000);
    const partial = applyEscrowRelease(hold, 1500, "2026-12-02T00:00:00.000Z");
    expect(partial.status).toBe("held");
    expect(partial.releasedAmountInCents).toBe(2500);
    const full = applyEscrowRelease(hold, 4000, "2026-12-02T00:00:00.000Z");
    expect(full.status).toBe("released");
    expect(full.releasedAt).toBe("2026-12-02T00:00:00.000Z");
  });

  it("capture ledger: buyer debit + net credit + commission entry, balanced to zero", () => {
    const entries = buildCaptureEntries(
      { ...baseIntent, status: "succeeded" },
      10000,
      9500,
      500,
      "2026-12-02T00:00:00.000Z",
      (prefix) => `${prefix}_fixed`,
    );
    expect(entries).toHaveLength(3);
    expect(entries.reduce((sum, e) => sum + e.amountInCents, 0)).toBe(0);
    expect(entries[0]).toMatchObject({ amountInCents: -10000, walletOwnerType: "user" });
    expect(entries[2]).toMatchObject({ type: "platform_commission", amountInCents: 500 });
  });
});
