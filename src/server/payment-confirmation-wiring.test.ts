import { describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  createPaymentConfirmationOrchestrator,
  PaymentOrchestrationRefusedError,
  type PaymentConfirmationDeps,
} from "./payment-confirmation-wiring.js";
import {
  HoldExpiredLatePaymentError,
  PaymentConfirmationConflictError,
} from "../../apps/booking/src/composition-root.js";

const SECRET = "secret-test-p532";
const PROVIDER = "satim";

function signedInput(overrides: Record<string, unknown> = {}) {
  const rawBody = JSON.stringify({ id: "evt-1", paymentIntentId: "pi-1", type: "payment.succeeded" });
  const timestamp = "1700000000";
  const signature = createHmac("sha256", SECRET).update(rawBody + timestamp).digest("hex");
  return { provider: PROVIDER, rawBody, signature, timestamp, ...overrides };
}

function makeDeps(overrides: Partial<PaymentConfirmationDeps> = {}) {
  const confirmHeldReservation = vi.fn(async () => ({
    confirmation: { id: "payconf-1" },
    replayed: false,
  }));
  const recordPaymentOrphan = vi.fn(async (input: { motif: string }) => ({
    orphan: { id: `orph-${input.motif}` },
    replayed: false,
  }));
  const deps: PaymentConfirmationDeps = {
    confirmHeldReservation,
    recordPaymentOrphan,
    getPaymentIntent: async () => ({
      id: "pi-1",
      status: "succeeded",
      amountReceivedInCents: 2500,
      currency: "EUR",
      tenantId: "default",
      metadata: { reservationId: "res-1", orderId: "order-1" },
    }),
    getOrder: async () => ({
      id: "order-1",
      status: "Paid",
      currency: "EUR",
      lineItems: [{ quantity: 2, unitPriceInCents: 1500, discountInCents: 500 }],
    }),
    webhookSecretFor: () => SECRET,
    tenantId: "default",
    ...overrides,
  };
  return { deps, confirmHeldReservation, recordPaymentOrphan };
}

describe("P5.3.2 orchestrateur billetterie", () => {
  it("happy path : webhook vérifié + intention succeeded + commande Paid + snapshot concordant ⇒ confirmation", async () => {
    const { deps, confirmHeldReservation, recordPaymentOrphan } = makeDeps();
    const orchestrator = createPaymentConfirmationOrchestrator(deps);
    const result = await orchestrator.handleBilletteriePayment(signedInput());
    expect(result).toEqual({
      outcome: "confirmed",
      reservationId: "res-1",
      confirmationId: "payconf-1",
      replayed: false,
    });
    expect(confirmHeldReservation).toHaveBeenCalledWith("res-1", {
      provider: PROVIDER,
      paymentIntentId: "pi-1",
      orderId: "order-1",
      providerEventId: "evt-1",
      amountInCents: 2500,
      currency: "EUR",
    });
    expect(recordPaymentOrphan).not.toHaveBeenCalled();
  });

  it("C4 : secret absent ⇒ refus fail-closed sans toucher Booking", async () => {
    const { deps, confirmHeldReservation } = makeDeps({ webhookSecretFor: () => undefined });
    const orchestrator = createPaymentConfirmationOrchestrator(deps);
    await expect(orchestrator.handleBilletteriePayment(signedInput())).rejects.toMatchObject({
      name: "PaymentOrchestrationRefusedError",
      code: "missing_webhook_secret",
    });
    expect(confirmHeldReservation).not.toHaveBeenCalled();
  });

  it("C4 : signature invalide ou absente ⇒ refus, aucune confirmation", async () => {
    const { deps, confirmHeldReservation } = makeDeps();
    const orchestrator = createPaymentConfirmationOrchestrator(deps);
    await expect(
      orchestrator.handleBilletteriePayment(signedInput({ signature: "00".repeat(32) })),
    ).rejects.toBeInstanceOf(PaymentOrchestrationRefusedError);
    await expect(
      orchestrator.handleBilletteriePayment(signedInput({ signature: undefined })),
    ).rejects.toMatchObject({ code: "invalid_signature" });
    expect(confirmHeldReservation).not.toHaveBeenCalled();
  });

  it("C5 : montant reçu ≠ snapshot ⇒ orphelin amount_mismatch, pas de confirmation", async () => {
    const { deps, confirmHeldReservation, recordPaymentOrphan } = makeDeps({
      getPaymentIntent: async () => ({
        id: "pi-1",
        status: "succeeded",
        amountReceivedInCents: 2400,
        currency: "EUR",
        tenantId: "default",
        metadata: { reservationId: "res-1", orderId: "order-1" },
      }),
    });
    const orchestrator = createPaymentConfirmationOrchestrator(deps);
    const result = await orchestrator.handleBilletteriePayment(signedInput());
    expect(result).toMatchObject({ outcome: "orphan", motif: "amount_mismatch" });
    expect(confirmHeldReservation).not.toHaveBeenCalled();
    expect(recordPaymentOrphan).toHaveBeenCalledWith(
      expect.objectContaining({ motif: "amount_mismatch", amountInCents: 2400, reservationId: "res-1" }),
    );
  });

  it("C5 : devise divergente ⇒ orphelin currency_mismatch", async () => {
    const { deps, confirmHeldReservation } = makeDeps({
      getOrder: async () => ({
        id: "order-1",
        status: "Paid",
        currency: "USD",
        lineItems: [{ quantity: 1, unitPriceInCents: 2500 }],
      }),
    });
    const orchestrator = createPaymentConfirmationOrchestrator(deps);
    const result = await orchestrator.handleBilletteriePayment(signedInput());
    expect(result).toMatchObject({ outcome: "orphan", motif: "currency_mismatch" });
    expect(confirmHeldReservation).not.toHaveBeenCalled();
  });

  it("commande non payée ⇒ orphelin order_not_paid ; intention non succeeded ⇒ intent_not_succeeded ; metadata absente ⇒ missing_correlation", async () => {
    const base = makeDeps({
      getOrder: async () => ({ id: "order-1", status: "PendingPayment", currency: "EUR", lineItems: [] }),
    });
    expect(
      await createPaymentConfirmationOrchestrator(base.deps).handleBilletteriePayment(signedInput()),
    ).toMatchObject({ outcome: "orphan", motif: "order_not_paid" });

    const intentState = makeDeps({
      getPaymentIntent: async () => ({
        id: "pi-1", status: "authorized", amountReceivedInCents: 0, currency: "EUR",
        tenantId: "default", metadata: {},
      }),
    });
    expect(
      await createPaymentConfirmationOrchestrator(intentState.deps).handleBilletteriePayment(signedInput()),
    ).toMatchObject({ outcome: "orphan", motif: "intent_not_succeeded" });

    const noMeta = makeDeps({
      getPaymentIntent: async () => ({
        id: "pi-1", status: "succeeded", amountReceivedInCents: 2500, currency: "EUR",
        tenantId: "default", metadata: {},
      }),
    });
    expect(
      await createPaymentConfirmationOrchestrator(noMeta.deps).handleBilletteriePayment(signedInput()),
    ).toMatchObject({ outcome: "orphan", motif: "missing_correlation" });
  });

  it("tardif et conflit Booking ⇒ orphelins typés (late_payment / correlation_conflict), jamais de confirmation", async () => {
    const late = makeDeps({
      confirmHeldReservation: async () => {
        throw new HoldExpiredLatePaymentError("res-1");
      },
    });
    expect(
      await createPaymentConfirmationOrchestrator(late.deps).handleBilletteriePayment(signedInput()),
    ).toMatchObject({ outcome: "orphan", motif: "late_payment" });

    const conflict = makeDeps({
      confirmHeldReservation: async () => {
        throw new PaymentConfirmationConflictError("res-1");
      },
    });
    expect(
      await createPaymentConfirmationOrchestrator(conflict.deps).handleBilletteriePayment(signedInput()),
    ).toMatchObject({ outcome: "orphan", motif: "correlation_conflict" });
  });

  it("intention d'un autre tenant ⇒ intent_not_found (aucune fuite inter-tenant)", async () => {
    const { deps, confirmHeldReservation } = makeDeps({
      getPaymentIntent: async () => ({
        id: "pi-1", status: "succeeded", amountReceivedInCents: 2500, currency: "EUR",
        tenantId: "autre-tenant", metadata: { reservationId: "res-1", orderId: "order-1" },
      }),
    });
    const result = await createPaymentConfirmationOrchestrator(deps).handleBilletteriePayment(signedInput());
    expect(result).toMatchObject({ outcome: "orphan", motif: "intent_not_found" });
    expect(confirmHeldReservation).not.toHaveBeenCalled();
  });
});
