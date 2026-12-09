/**
 * Shifty — characterization tests (Phase 2 hexagonal migration).
 *
 * Written against the pre-refactor route handlers BEFORE extraction to
 * pin observable behavior: statuses, error codes/messages, ledger
 * entries, events, idempotency keys. The assertions survived the
 * extraction to application use cases unchanged; only the injection
 * harness moved (former `context.container.get("shifty.*")` lookups ->
 * typed `ShiftyServices` factories), plus one bug fix: authorize /
 * capture / confirm / cancel extracted the id with `.pop()` (the
 * action segment) and always 404'd on documented URLs — extraction
 * now takes the `:id` segment. That is why the lifecycle assertions
 * below initially failed against the old handlers (404) and pass now.
 */
import { describe, expect, it } from "vitest";
import { createCapturePaymentIntentHandler } from "./presentation/http/payment-intents/capture.post.js";
import { createAuthorizePaymentIntentHandler } from "./presentation/http/payment-intents/authorize.post.js";
import { createPaymentIntentHandler } from "./presentation/http/payment-intents/create.post.js";
import { createConfirmPaymentIntentHandler } from "./presentation/http/payment-intents/confirm.post.js";
import { createCreateRefundHandler } from "./presentation/http/refunds/create.post.js";
import { createRetryRefundHandler } from "./presentation/http/refunds/retry.post.js";
import { createGetWalletHandler } from "./presentation/http/wallets/get.get.js";
import { createRechargeWalletHandler } from "./presentation/http/wallets/recharge.post.js";
import { createEscrowHoldHandler } from "./presentation/http/wallets/escrow-hold.post.js";
import { createEscrowReleaseHandler } from "./presentation/http/wallets/escrow-release.post.js";
import { createPayoutHandler } from "./presentation/http/wallets/payout.post.js";
import { createListLedgerEntriesHandler } from "./presentation/http/ledger/get.get.js";
import { createProviderWebhookHandler } from "./presentation/http/webhooks/provider.post.js";
import type { Wallet } from "./domain/wallet-repository.port.js";
import type { EscrowHold } from "./domain/escrow-hold-repository.port.js";
import type { Payout } from "./domain/payout-repository.port.js";
import type { PaymentIntent } from "./domain/payment-intent-repository.port.js";
import type { Refund } from "./domain/refund-repository.port.js";
import type { FinancialEntry } from "./domain/financial-entry-repository.port.js";
import type { IdempotencyRecord } from "./domain/idempotency-store.port.js";
import type { ShiftyServices, ShiftyStores } from "./application/shifty-services.js";
import type { ShiftyHttpRequest, ShiftyParsedUrl, ShiftyRequestContext } from "./presentation/http/http-context.js";

type AnyRecord = Record<string, unknown>;

function makeIntent(overrides: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    id: "pi_12345678",
    referenceId: "order-1",
    referenceType: "order",
    amountInCents: 10000,
    currency: "EUR",
    status: "processing",
    provider: "manual",
    providerPaymentId: "manual_pi_x",
    providerData: null,
    idempotencyKey: null,
    amountReceivedInCents: 0,
    amountRefundedInCents: 0,
    metadata: {},
    tenantId: "tenant-1",
    spaceId: "space-1",
    userId: "user-1",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    capturedAt: null,
    canceledAt: null,
    ...overrides,
  };
}

// Minimal in-memory repos (the pre-existing in-memory repositories were
// removed from the working tree by concurrent loader work; these fakes
// implement the same ports for tests only).
function makeWorld() {
  const intents = new Map<string, PaymentIntent>();
  const refunds = new Map<string, Refund>();
  const entries: FinancialEntry[] = [];
  const idem = new Map<string, IdempotencyRecord>();
  const published: Array<{ event: string; payload: AnyRecord }> = [];

  const wallets = new Map<string, Wallet>();
  const holds = new Map<string, EscrowHold>();
  const payouts = new Map<string, Payout>();
  const webhookEvents = new Map<string, unknown>();

  const stores: ShiftyStores = {
    paymentIntents: {
      get: async (id) => intents.get(id),
      save: async (pi) => void intents.set(pi.id, pi),
      listByTenant: async () => [...intents.values()],
    },
    refunds: {
      get: async (id) => refunds.get(id),
      save: async (r) => void refunds.set(r.id, r),
      listByTenant: async () => [...refunds.values()],
    },
    wallets: {
      get: async (id) => wallets.get(id),
      save: async (w) => void wallets.set(w.id, w),
      listByTenant: async (tenantId) => [...wallets.values()].filter((w) => w.tenantId === tenantId),
      count: async () => wallets.size,
    },
    escrowHolds: {
      get: async (id) => holds.get(id),
      save: async (h) => void holds.set(h.id, h),
    },
    payouts: {
      get: async (id) => payouts.get(id),
      save: async (p) => void payouts.set(p.id, p),
    },
    webhookEvents: {
      get: async (id) => webhookEvents.get(id) as never,
      save: async (e) => void webhookEvents.set(e.id, e),
    },
    financialEntries: {
      append: async (e) => void entries.push(e),
      listByTenant: async () => entries,
    },
  };

  const services: ShiftyServices = {
    ...stores,
    idempotencyStore: {
      has: async (k) => idem.has(k),
      get: async (k) => idem.get(k),
      set: async (k, v) => void idem.set(k, v),
    },
    eventBus: {
      subscribe: () => undefined,
      publish: (event, payload) => void published.push({ event, payload: payload as AnyRecord }),
    },
    config: { defaultCommissionRateBps: 500 },
    runInTransaction: (work) => work(stores),
  };

  const context: ShiftyRequestContext = {
    tenantId: "tenant-1",
    spaceId: "space-1",
    auth: { userId: "user-1", tenantId: "tenant-1", spaceId: "space-1", permissions: [], roles: [] },
    idempotencyKey: "key-1",
    requestId: "req-1",
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined },
  };

  const handlers = {
    authorize: createAuthorizePaymentIntentHandler(() => services),
    capture: createCapturePaymentIntentHandler(() => services),
    create: createPaymentIntentHandler(() => services),
    confirm: createConfirmPaymentIntentHandler(() => services),
    createRefund: createCreateRefundHandler(() => services),
    retryRefund: createRetryRefundHandler(() => services),
    getWallet: createGetWalletHandler(() => services),
    recharge: createRechargeWalletHandler(() => services),
    escrowHold: createEscrowHoldHandler(() => services),
    escrowRelease: createEscrowReleaseHandler(() => services),
    payout: createPayoutHandler(() => services),
    listLedger: createListLedgerEntriesHandler(() => services),
    webhook: createProviderWebhookHandler(() => services),
  };

  return { intents, refunds, wallets, holds, payouts, webhookEvents, entries, idem, published, context, handlers };
}

function reqWithBody(body: unknown, headers: Record<string, string> = {}): ShiftyHttpRequest {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  async function* gen(): AsyncGenerator<Buffer> {
    yield Buffer.from(text);
  }
  return Object.assign(gen(), { headers }) as ShiftyHttpRequest;
}

function parsed(pathname: string, query: Record<string, string> = {}): ShiftyParsedUrl {
  return { pathname, query };
}

describe("shifty characterization — payment intent lifecycle", () => {
  it("authorize: requires_confirmation -> processing + provider id + event + idempotency key", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "requires_confirmation" }));

    const res = await w.handlers.authorize(
      reqWithBody({}),
      undefined,
      parsed("/api/shifty/payment-intents/pi_12345678/authorize"),
      w.context,
    );

    expect(res.status).toBe(200);
    const body = JSON.parse(res.body) as AnyRecord;
    const data = body["data"] as AnyRecord;
    expect((data["paymentIntent"] as PaymentIntent).status).toBe("processing");
    expect((data["paymentIntent"] as PaymentIntent).providerPaymentId).toContain("manual_pi_pi_12345");
    expect(data["clientAction"]).toEqual({ type: "none" });
    expect(res.headers["Idempotency-Key"]).toBe("key-1");
    expect(w.idem.has("key-1:authorize")).toBe(true);
    expect(w.published.map((p) => p.event)).toEqual(["shifty.payment_intent.authorized"]);
  });

  it("authorize: wrong status -> 422 INVALID_STATE_TRANSITION with exact message", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "requires_payment_method" }));

    const res = await w.handlers.authorize(
      reqWithBody({}),
      undefined,
      parsed("/api/shifty/payment-intents/pi_12345678/authorize"),
      w.context,
    );

    expect(res.status).toBe(422);
    const body = JSON.parse(res.body) as AnyRecord;
    expect(body["error"]).toMatchObject({
      code: "INVALID_STATE_TRANSITION",
      message: "Cannot authorize payment intent in status requires_payment_method",
    });
  });

  it("capture: processing -> succeeded, commission 5% split across 3 ledger entries", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "processing" }));

    const res = await w.handlers.capture(
      reqWithBody({}),
      undefined,
      parsed("/api/shifty/payment-intents/pi_12345678/capture"),
      w.context,
    );

    expect(res.status).toBe(200);
    const body = JSON.parse(res.body) as AnyRecord;
    const intent = body["data"] as PaymentIntent;
    expect(intent.status).toBe("succeeded");
    expect(intent.amountReceivedInCents).toBe(10000);
    expect(intent.capturedAt).not.toBeNull();

    expect(w.entries).toHaveLength(3);
    expect(w.entries[0]).toMatchObject({ type: "payment_received", amountInCents: -10000, walletId: "wal-user:user-1", walletOwnerType: "user" });
    expect(w.entries[1]).toMatchObject({ type: "payment_received", amountInCents: 9500, walletId: "wal-tenant:tenant-1", walletOwnerType: "tenant" });
    expect(w.entries[2]).toMatchObject({ type: "platform_commission", amountInCents: 500, walletId: "wal-tenant:tenant-1_commission" });
    expect(w.idem.has("key-1:capture")).toBe(true);
    expect(w.published.map((p) => p.event)).toEqual([
      "shifty.payment_intent.captured",
      "shifty.ledger.entry_recorded",
    ]);
    expect(w.published[0]?.payload).toMatchObject({ providerFeeInCents: 500, amountReceivedInCents: 10000 });
  });

  it("capture: partial amount uses input amount for received + commission base", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "authorized" }));

    const res = await w.handlers.capture(
      reqWithBody({ amountInCents: 4000 }),
      undefined,
      parsed("/api/shifty/payment-intents/pi_12345678/capture"),
      w.context,
    );

    expect(res.status).toBe(200);
    expect(w.entries[0]?.amountInCents).toBe(-4000);
    expect(w.entries[1]?.amountInCents).toBe(3800);
    expect(w.entries[2]?.amountInCents).toBe(200);
  });

  it("capture: wrong tenant -> 404 NOT_FOUND", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ tenantId: "other-tenant" }));

    const res = await w.handlers.capture(
      reqWithBody({}),
      undefined,
      parsed("/api/shifty/payment-intents/pi_12345678/capture"),
      w.context,
    );

    expect(res.status).toBe(404);
    expect((JSON.parse(res.body) as AnyRecord)["error"]).toMatchObject({ code: "NOT_FOUND", message: "Payment intent not found" });
  });

  it("create+confirm: 201 requires_payment_method, confirm requires paymentMethodId", async () => {
    const w = makeWorld();

    const created = await w.handlers.create(
      reqWithBody({
        referenceId: "order-9",
        referenceType: "order",
        amountInCents: 2500,
        currency: "EUR",
        provider: "manual",
        returnUrl: "https://x/return",
        customerEmail: "a@b.c",
      }),
      undefined,
      parsed("/api/shifty/payment-intents"),
      w.context,
    );
    expect(created.status).toBe(201);
    const pi = (JSON.parse(created.body) as AnyRecord)["data"] as PaymentIntent;
    expect(pi.status).toBe("requires_payment_method");
    expect(pi.tenantId).toBe("tenant-1");
    expect(pi.userId).toBe("user-1");
    expect(w.entries).toHaveLength(1);
    expect(w.entries[0]).toMatchObject({ type: "payment_received", amountInCents: 2500 });
    expect(w.published.map((p) => p.event)).toEqual(["shifty.payment_intent.created"]);

    const missing = await w.handlers.confirm(
      reqWithBody({}),
      undefined,
      parsed(`/api/shifty/payment-intents/${pi.id}/confirm`),
      w.context,
    );
    expect(missing.status).toBe(400);
    expect((JSON.parse(missing.body) as AnyRecord)["error"]).toMatchObject({ code: "VALIDATION_ERROR", message: "Missing paymentMethodId" });

    const confirmed = await w.handlers.confirm(
      reqWithBody({ paymentMethodId: "pm_1" }),
      undefined,
      parsed(`/api/shifty/payment-intents/${pi.id}/confirm`),
      w.context,
    );
    expect(confirmed.status).toBe(200);
    const after = (JSON.parse(confirmed.body) as AnyRecord)["data"] as PaymentIntent;
    expect(after.status).toBe("requires_confirmation");
    expect(after.providerData).toMatchObject({ paymentMethodId: "pm_1" });
  });
});

describe("shifty characterization — refunds", () => {
  it("create refund on succeeded intent -> pending, currency/provider from intent, event", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "succeeded", amountReceivedInCents: 10000 }));

    const res = await w.handlers.createRefund(
      reqWithBody({ paymentIntentId: "pi_12345678", amountInCents: 4000, reason: "broken" }),
      undefined,
      parsed("/api/shifty/refunds"),
      w.context,
    );

    expect(res.status).toBe(201);
    const refund = (JSON.parse(res.body) as AnyRecord)["data"] as Refund;
    expect(refund.status).toBe("pending");
    expect(refund.currency).toBe("EUR");
    expect(refund.provider).toBe("manual");
    expect(refund.userId).toBe("user-1");
    expect(w.published.map((p) => p.event)).toEqual(["shifty.refund.created"]);
    // intent untouched by creation
    expect(w.intents.get("pi_12345678")?.amountRefundedInCents).toBe(0);
  });

  it("create refund over max refundable -> 422 CONFLICT with exact message", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "succeeded", amountReceivedInCents: 10000, amountRefundedInCents: 3000 }));

    const res = await w.handlers.createRefund(
      reqWithBody({ paymentIntentId: "pi_12345678", amountInCents: 8000, reason: "too much" }),
      undefined,
      parsed("/api/shifty/refunds"),
      w.context,
    );

    expect(res.status).toBe(422);
    expect((JSON.parse(res.body) as AnyRecord)["error"]).toMatchObject({
      code: "CONFLICT",
      message: "Refund amount exceeds max refundable: 7000",
    });
  });

  it("retry failed refund -> succeeded, intent partially_refunded, balanced ledger entries", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "succeeded", amountReceivedInCents: 10000 }));
    const refund: Refund = {
      id: "ref_1",
      paymentIntentId: "pi_12345678",
      amountInCents: 4000,
      currency: "EUR",
      reason: "broken",
      status: "failed",
      provider: "manual",
      providerRefundId: null,
      idempotencyKey: null,
      tenantId: "tenant-1",
      spaceId: "space-1",
      userId: "user-1",
      metadata: {},
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
      processedAt: null,
      failedAt: null,
      failureReason: null,
    };
    w.refunds.set("ref_1", refund);

    const res = await w.handlers.retryRefund(
      reqWithBody({}),
      undefined,
      parsed("/api/shifty/refunds/ref_1/retry"),
      w.context,
    );

    expect(res.status).toBe(200);
    const after = (JSON.parse(res.body) as AnyRecord)["data"] as Refund;
    expect(after.status).toBe("succeeded");
    expect(after.providerRefundId).toContain("manual_ref_");
    expect(after.processedAt).not.toBeNull();

    const intent = w.intents.get("pi_12345678");
    expect(intent?.amountRefundedInCents).toBe(4000);
    expect(intent?.status).toBe("partially_refunded");

    expect(w.entries).toHaveLength(2);
    expect(w.entries[0]).toMatchObject({ type: "payment_refunded", amountInCents: -4000, walletId: "wal-tenant:tenant-1" });
    expect(w.entries[1]).toMatchObject({ type: "payment_refunded", amountInCents: 4000, walletId: "wal-user:user-1" });
    expect(w.published.map((p) => p.event)).toEqual(["shifty.refund.succeeded"]);
  });

  it("retry non-failed refund -> 422 INVALID_STATE_TRANSITION", async () => {
    const w = makeWorld();
    w.intents.set("pi_12345678", makeIntent({ status: "succeeded", amountReceivedInCents: 10000 }));
    const refund: Refund = {
      id: "ref_1", paymentIntentId: "pi_12345678", amountInCents: 100, currency: "EUR", reason: "x",
      status: "pending", provider: "manual", providerRefundId: null, idempotencyKey: null,
      tenantId: "tenant-1", spaceId: "space-1", userId: "user-1", metadata: {},
      createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z",
      processedAt: null, failedAt: null, failureReason: null,
    };
    w.refunds.set("ref_1", refund);

    const res = await w.handlers.retryRefund(reqWithBody({}), undefined, parsed("/api/shifty/refunds/ref_1/retry"), w.context);

    expect(res.status).toBe(422);
    expect((JSON.parse(res.body) as AnyRecord)["error"]).toMatchObject({
      code: "INVALID_STATE_TRANSITION",
      message: "Cannot retry refund in status pending",
    });
  });
});

describe("shifty characterization — wallets / escrow / payout / ledger / webhook", () => {
  function seedWallet(overrides: Partial<Wallet> = {}): Wallet {
    const wallet: Wallet = {
      id: "wal-space:space-1",
      ownerId: "space-1",
      ownerType: "space",
      balanceInCents: 10000,
      currency: "EUR",
      isEscrowEnabled: true,
      escrowBalanceInCents: 0,
      tenantId: "tenant-1",
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
      ...overrides,
    };
    return wallet;
  }

  it("get wallet: missing wallet auto-created with EUR/zero defaults", async () => {
    const w = makeWorld();
    const res = await w.handlers.getWallet(reqWithBody({}), undefined, parsed("/api/shifty/wallets/user/user-9"), w.context);
    expect(res.status).toBe(200);
    const wallet = (JSON.parse(res.body) as AnyRecord)["data"] as Wallet;
    expect(wallet).toMatchObject({ id: "wal-user:user-9", balanceInCents: 0, currency: "EUR", isEscrowEnabled: false });
    expect(w.wallets.get("wal-user:user-9")).toBeDefined();
  });

  it("recharge: credits wallet, appends wallet_recharge entry, publishes balance_changed", async () => {
    const w = makeWorld();
    w.wallets.set("wal-space:space-1", seedWallet());
    const res = await w.handlers.recharge(
      reqWithBody({ amountInCents: 2500, currency: "EUR", paymentIntentId: "pi_x" }),
      undefined,
      parsed("/api/shifty/wallets/space/space-1/recharge"),
      w.context,
    );
    expect(res.status).toBe(200);
    const wallet = (JSON.parse(res.body) as AnyRecord)["data"] as Wallet;
    expect(wallet.balanceInCents).toBe(12500);
    expect(w.entries).toHaveLength(1);
    expect(w.entries[0]).toMatchObject({ type: "wallet_recharge", amountInCents: 2500, referenceId: "pi_x", referenceType: "wallet" });
    expect(w.published[0]).toMatchObject({ event: "shifty.wallet.balance_changed" });
    expect(w.published[0]?.payload).toMatchObject({ previousBalanceInCents: 10000, newBalanceInCents: 12500 });
  });

  it("escrow hold+release: space-only, funds move balance->escrow->balance with entries", async () => {
    const w = makeWorld();
    w.wallets.set("wal-space:space-1", seedWallet());

    const notSpace = await w.handlers.escrowHold(
      reqWithBody({ amountInCents: 100, referenceType: "order", referenceId: "o1" }),
      undefined,
      parsed("/api/shifty/wallets/user/user-1/escrow-hold"),
      w.context,
    );
    expect(notSpace.status).toBe(422);
    expect((JSON.parse(notSpace.body) as AnyRecord)["error"]).toMatchObject({ code: "VALIDATION_ERROR", message: "Escrow holds only supported for space wallets" });

    const held = await w.handlers.escrowHold(
      reqWithBody({ amountInCents: 4000, referenceType: "order", referenceId: "o1" }),
      undefined,
      parsed("/api/shifty/wallets/space/space-1/escrow-hold"),
      w.context,
    );
    expect(held.status).toBe(200);
    const holdData = (JSON.parse(held.body) as AnyRecord)["data"] as { hold: EscrowHold; wallet: Wallet };
    expect(holdData.hold.status).toBe("held");
    expect(holdData.wallet.balanceInCents).toBe(6000);
    expect(holdData.wallet.escrowBalanceInCents).toBe(4000);
    expect(w.entries[0]).toMatchObject({ type: "escrow_held", amountInCents: -4000, referenceType: "escrow_hold" });

    const released = await w.handlers.escrowRelease(
      reqWithBody({ holdId: holdData.hold.id, amountInCents: 4000 }),
      undefined,
      parsed("/api/shifty/wallets/space/space-1/escrow-release"),
      w.context,
    );
    expect(released.status).toBe(200);
    const relData = (JSON.parse(released.body) as AnyRecord)["data"] as { hold: EscrowHold; wallet: Wallet };
    expect(relData.hold.status).toBe("released");
    expect(relData.wallet.balanceInCents).toBe(10000);
    expect(relData.wallet.escrowBalanceInCents).toBe(0);
    expect(w.entries[1]).toMatchObject({ type: "escrow_released", amountInCents: 4000, referenceType: "escrow_release" });
    expect(w.published.map((p) => p.event)).toEqual(["shifty.escrow.held", "shifty.escrow.released"]);
  });

  it("escrow hold with insufficient balance -> 422 INSUFFICIENT_FUNDS", async () => {
    const w = makeWorld();
    w.wallets.set("wal-space:space-1", seedWallet({ balanceInCents: 100 }));
    const res = await w.handlers.escrowHold(
      reqWithBody({ amountInCents: 4000, referenceType: "order", referenceId: "o1" }),
      undefined,
      parsed("/api/shifty/wallets/space/space-1/escrow-hold"),
      w.context,
    );
    expect(res.status).toBe(422);
    expect((JSON.parse(res.body) as AnyRecord)["error"]).toMatchObject({ code: "INSUFFICIENT_FUNDS", message: "Insufficient balance for escrow hold" });
  });

  it("payout: debits wallet, creates pending payout, appends payout_initiated entry (201)", async () => {
    const w = makeWorld();
    w.wallets.set("wal-space:space-1", seedWallet());
    const res = await w.handlers.payout(
      reqWithBody({ amountInCents: 3000, currency: "EUR", destination: { type: "bank", iban: "FRxx" } }),
      undefined,
      parsed("/api/shifty/wallets/space/space-1/payout"),
      w.context,
    );
    expect(res.status).toBe(201);
    const data = (JSON.parse(res.body) as AnyRecord)["data"] as { payout: Payout; wallet: Wallet };
    expect(data.payout.status).toBe("pending");
    expect(data.payout.provider).toBe("stripe");
    expect(data.wallet.balanceInCents).toBe(7000);
    expect(w.entries[0]).toMatchObject({ type: "payout_initiated", amountInCents: -3000, referenceType: "payout" });
    expect(w.entries[0]?.description).toBe("Payout initiated to bank");
    expect(w.published.map((p) => p.event)).toEqual(["shifty.payout.created"]);
  });

  it("ledger entries: tenant filter + type filter + pagination meta", async () => {
    const w = makeWorld();
    w.entries.push(
      { id: "fe_1", type: "wallet_recharge", amountInCents: 100, currency: "EUR", walletId: "wal-a", walletOwnerType: "space", walletOwnerId: "s1", referenceId: "r1", referenceType: "wallet", tenantId: "tenant-1", spaceId: null, description: "d", createdAt: "2026-12-01T10:00:00.000Z" },
      { id: "fe_2", type: "payout_initiated", amountInCents: -50, currency: "EUR", walletId: "wal-a", walletOwnerType: "space", walletOwnerId: "s1", referenceId: "r2", referenceType: "payout", tenantId: "tenant-1", spaceId: null, description: "d", createdAt: "2026-12-01T11:00:00.000Z" },
    );
    const res = await w.handlers.listLedger(reqWithBody({}), undefined, parsed("/api/shifty/ledger/entries", { type: "wallet_recharge" }), w.context);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body) as AnyRecord;
    expect(body["data"]).toHaveLength(1);
    expect(body["meta"]).toMatchObject({ pagination: { cursor: null, hasMore: false, limit: 100 } });
  });

  it("webhook: stores event, routes provider event, duplicate delivery is idempotent", async () => {
    const w = makeWorld();
    const payload = { id: "evt_1", type: "payment_intent.succeeded", data: { object: { id: "pi_ext" } } };
    const res = await w.handlers.webhook(
      reqWithBody(JSON.stringify(payload)),
      undefined,
      parsed("/api/shifty/webhooks/stripe"),
      w.context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ received: true });
    expect(w.webhookEvents.has("evt_1")).toBe(true);
    expect(w.published.map((p) => p.event)).toEqual(["shifty.payment_intent.provider_event"]);
    expect(w.published[0]?.payload).toMatchObject({ provider: "stripe", paymentIntentId: "pi_ext" });

    const dup = await w.handlers.webhook(
      reqWithBody(JSON.stringify(payload)),
      undefined,
      parsed("/api/shifty/webhooks/stripe"),
      w.context,
    );
    expect(dup.status).toBe(200);
    expect(w.published).toHaveLength(1);
  });
});
