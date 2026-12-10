/**
 * @mosaix/payments — Booking Payment Service Tests
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { BookingPaymentCurrency, BookingPaymentIntent } from "@mosaix/contracts";
import {
  BookingPaymentService,
  InMemoryIdempotencyPort,
  InMemorySignaturePort,
  InMemoryPaymentProvider,
  InMemoryValidationPort,
} from "./index.js";

/**
 * Structural peeks at the in-memory ports' private stores (test-only).
 * Field shapes mirror the private declarations in ./ports.ts and
 * ./booking-payment-service.ts exactly, so the intersection assertions
 * at the use sites stay type-honest without `any`.
 */
interface PaymentProviderInternals {
  authorized: Map<string, { providerRef: string; amountMinor: number }>;
  captured: Set<string>;
  voids: Set<string>;
}

/** Mirrors the (unexported) ReservationLike shape in ./ports.ts. */
interface ReservationState {
  id: string;
  slotId: string;
  customerId: string;
  status: string;
  holdExpiresAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface ValidationInternals {
  reservations: Map<string, ReservationState>;
}

interface BookingPaymentServiceInternals {
  paymentIntents: Map<string, BookingPaymentIntent>;
}

describe("BookingPaymentService", () => {
  let service: BookingPaymentService;
  let idempotency: InMemoryIdempotencyPort;
  let signature: InMemorySignaturePort;
  let provider: InMemoryPaymentProvider;
  let validation: InMemoryValidationPort;

  const nowIso = (): string => new Date().toISOString();

  beforeEach(() => {
    idempotency = new InMemoryIdempotencyPort();
    signature = new InMemorySignaturePort();
    provider = new InMemoryPaymentProvider();
    validation = new InMemoryValidationPort();

    service = new BookingPaymentService(provider, validation, idempotency, signature);
  });

  afterEach(() => {
    provider.reset();
  });

  function createValidReservation() {
    validation.addReservation({
      id: "res_123",
      slotId: "slot_456",
      customerId: "customer_456",
      status: "held",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }

  function createValidSlot() {
    validation.addSlot({
      id: "slot_456",
      price: 25,
      currency: "EUR",
      startTime: "2026-12-01T10:00:00Z",
      endTime: "2026-12-01T11:00:00Z",
    });
  }

  function createPaymentIntentInput(overrides: Partial<{
    reservationId: string;
    slotId: string;
    customerId: string;
    amountMinor: number;
    currency: BookingPaymentCurrency;
    idempotencyKey: string;
    signature: string;
    keyId: string;
    algorithm: "ed25519" | "ecdsa-p256" | "rsa-pss-4096";
    clientTimestamp: string;
  }> = {}) {
    return {
      reservationId: "res_123",
      slotId: "slot_456",
      customerId: "customer_456",
      amountMinor: 2500,
      currency: "EUR",
      idempotencyKey: `key_${Date.now()}`,
      signature: "test_signature",
      keyId: "key_abc",
      algorithm: "ed25519" as const,
      clientTimestamp: nowIso(),
      ...overrides,
    };
  }

  describe("createPaymentIntent", () => {
    it("should create a payment intent successfully", async () => {
      createValidReservation();
      createValidSlot();

      const input = createPaymentIntentInput();
      const result = await service.createPaymentIntent(input);

      expect(result).toBeDefined();
      expect(result.id).toMatch(/^pi_/);
      expect(result.reservationId).toBe("res_123");
      expect(result.slotId).toBe("slot_456");
      expect(result.amountMinor).toBe(2500);
      expect(result.currency).toBe("EUR");
      expect(result.status).toBe("requires_payment_method");
      expect(result.idempotencyKey).toBe(input.idempotencyKey);
      expect(result.signature).toBe(input.signature);
      expect(result.discountMinor).toBe(0);
    });

    it("should reject duplicate idempotency key", async () => {
      createValidReservation();

      const firstInput = createPaymentIntentInput();

      await service.createPaymentIntent(firstInput);

      // Try to create again with the same idempotency key
      await expect(
        service.createPaymentIntent(firstInput)
      ).rejects.toThrow("Idempotency key already used");
    });

    it("should reject invalid client timestamp too old", async () => {
      createValidReservation();

      const oldTime = new Date(Date.now() - 6 * 60 * 1000).toISOString();

      const input = createPaymentIntentInput({ clientTimestamp: oldTime });

      await expect(service.createPaymentIntent(input)).rejects.toThrow("Client timestamp too old");
    });

    it("should reject invalid client timestamp in the future", async () => {
      createValidReservation();

      const futureTime = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      const input = createPaymentIntentInput({ clientTimestamp: futureTime });

      await expect(service.createPaymentIntent(input)).rejects.toThrow("Client timestamp is in the future");
    });

    it("should compute discount if validation port returns it", async () => {
      createValidReservation();
      createValidSlot();

      // Mock computeDiscount to return 10 GBP
      validation.computeDiscount = async () => ({ discountMinor: 1500, discountReason: "early_bird_10_pct" });

      const input = createPaymentIntentInput({ currency: "GBP" });

      const result = await service.createPaymentIntent(input);

      expect(result.amountMinor).toBe(1000); // 2500 - 1500 discount
      expect(result.currency).toBe("GBP");
      expect(result.discountMinor).toBe(1500);
    });
  });

  describe("authorizePayment", () => {
    let paymentIntentId: string;

    beforeEach(async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());
      paymentIntentId = createResult.id;
    });

    it("should authorize payment successfully", async () => {
      const result = await service.authorizePayment(paymentIntentId, "https://example.com/callback", "test@example.com", "Test User");

      expect(result.success).toBe(true);
      expect(result.paymentIntent.status).toBe("authorized");
      expect(result.paymentIntent.authorizedAt).toBeDefined();
      expect(result.paymentIntent.providerRef).toBeDefined();
      expect(result.redirectUrl).toBeDefined();

      // Verify provider was called
      const authCount = (provider as InMemoryPaymentProvider & PaymentProviderInternals).authorized.size;
      expect(authCount).toBe(1);
    });

    it("should reject authorization with invalid payment intent", async () => {
      const result = await service.authorizePayment("non_existent_id", "https://example.com/callback", "test@example.com", "Test User");

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("NOT_FOUND");
      expect(result.paymentIntent).toBeDefined();
    });

    it("should reject authorization with invalid status", async () => {
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.status = "failed";
      intent.failedAt = nowIso();
      service.paymentIntents.set(paymentIntentId, intent);

      const result = await service.authorizePayment(paymentIntentId, "https://example.com/callback", "test@example.com", "Test User");

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("INVALID_STATUS");
      expect(result.paymentIntent.status).toBe("failed");
    });

    it("should transition status correctly through full flow", async () => {
      // Start with a freshly created payment intent (status: requires_payment_method)
      let intent = service.getPaymentIntent(paymentIntentId);
      // Initial status is requires_payment_method (set during createPaymentIntent)
      expect(intent!.status).toBe("requires_payment_method");

      // Authorize
      const authResult = await service.authorizePayment(paymentIntentId, "https://example.com/callback", "test@example.com", "Test User");
      expect(authResult.success).toBe(true);
      intent = service.getPaymentIntent(paymentIntentId);
      expect(intent!.status).toBe("authorized");

      // Capture
      const captureResult = await service.capturePayment(paymentIntentId);
      expect(captureResult.success).toBe(true);
      intent = service.getPaymentIntent(paymentIntentId);
      expect(intent!.status).toBe("captured");
      expect(intent!.amountCapturedMinor).toBe(2500);

      // Refund partial
      const refundResult = await service.refundPayment(paymentIntentId, 1000);
      expect(refundResult.success).toBe(true);
      intent = service.getPaymentIntent(paymentIntentId);
      expect(intent!.status).toBe("partially_refunded");
      expect(intent!.amountRefundedMinor).toBe(1000);

      // Refund full
      const fullRefundResult = await service.refundPayment(paymentIntentId, 1500);
      expect(fullRefundResult.success).toBe(true);
      intent = service.getPaymentIntent(paymentIntentId);
      expect(intent!.status).toBe("refunded");
      expect(intent!.amountCapturedMinor).toBe(2500);
      expect(intent!.amountRefundedMinor).toBe(2500);
    });
  });

  describe("capturePayment", () => {
    let paymentIntentId: string;

    beforeEach(async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());
      paymentIntentId = createResult.id;

      await service.authorizePayment(paymentIntentId, "https://example.com/callback", "test@example.com", "Test User");
    });

    it("should capture payment successfully", async () => {
      const result = await service.capturePayment(paymentIntentId);

      expect(result.success).toBe(true);
      expect(result.paymentIntent.status).toBe("captured");
      expect(result.paymentIntent.capturedAt).toBeDefined();
      expect(result.paymentIntent.amountCapturedMinor).toBe(2500);

      // Verify reservation was marked as paid
      const reservation = (validation as InMemoryValidationPort & ValidationInternals).reservations.get("res_123");
      expect(reservation?.status).toBe("confirmed");
    });

    it("should reject capture with invalid payment intent", async () => {
      const result = await service.capturePayment("non_existent_id");

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("NOT_FOUND");
    });

    it("should reject capture with invalid status", async () => {
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.status = "failed";
      service.paymentIntents.set(paymentIntentId, intent);

      const result = await service.capturePayment(paymentIntentId);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("INVALID_STATUS");
    });

    it("should reject capture without provider ref", async () => {
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.status = "authorized";
      intent.providerRef = undefined;
      service.paymentIntents.set(paymentIntentId, intent);

      const result = await service.capturePayment(paymentIntentId);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("NO_PROVIDER_REF");
    });
  });

  describe("cancelPayment", () => {
    let paymentIntentId: string;

    beforeEach(async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());
      paymentIntentId = createResult.id;

      // Include provider ref (happy path for cancel)
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.providerRef = `prov_${intent.id}`;
      service.paymentIntents.set(paymentIntentId, intent);
    });

    it("should cancel payment successfully", async () => {
      const result = await service.cancelPayment(paymentIntentId);

      expect(result.success).toBe(true);
      expect(result.paymentIntent.status).toBe("canceled");
      expect(result.paymentIntent.canceledAt).toBeDefined();

      // Verify reservation was marked as failed and slot hold was released
      const reservation = (validation as InMemoryValidationPort & ValidationInternals).reservations.get("res_123");
      expect(reservation?.status).toBe("cancelled");
      expect(reservation?.cancelledAt).toBeDefined();
    });

    it("should reject cancel with invalid payment intent", async () => {
      const result = await service.cancelPayment("non_existent_id");

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("NOT_FOUND");
    });

    it("should reject cancel with invalid status", async () => {
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.status = "captured";
      service.paymentIntents.set(paymentIntentId, intent);

      const result = await service.cancelPayment(paymentIntentId);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("INVALID_STATUS");
    });

    it("should void with provider when payment is authorized", async () => {
      // Use the payment intent from beforeEach and authorize it properly
      await service.authorizePayment(paymentIntentId, "https://example.com/callback", "test@example.com", "Test User");

      // Now cancel should void with provider
      const result = await service.cancelPayment(paymentIntentId);

      expect(result.success).toBe(true);
      expect(result.paymentIntent.status).toBe("canceled");

      // Verify void was called with provider
      const voidCount = (provider as InMemoryPaymentProvider & PaymentProviderInternals).voids.size;
      expect(voidCount).toBe(1);
    });
  });

  describe("refundPayment", () => {
    let paymentIntentId: string;

    beforeEach(async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());
      paymentIntentId = createResult.id;

      await service.authorizePayment(paymentIntentId, "https://example.com/callback", "test@example.com", "Test User");
      await service.capturePayment(paymentIntentId);
    });

    it("should refund partial amount successfully", async () => {
      const result = await service.refundPayment(paymentIntentId, 1000);

      expect(result.success).toBe(true);
      expect(result.refundedAmountMinor).toBe(1000);

      const intent = service.getPaymentIntent(paymentIntentId);
      expect(intent!.status).toBe("partially_refunded");
      expect(intent!.amountRefundedMinor).toBe(1000);
    });

    it("should refund full amount successfully", async () => {
      const result = await service.refundPayment(paymentIntentId, 2500);

      expect(result.success).toBe(true);
      expect(result.refundedAmountMinor).toBe(2500);

      const intent = service.getPaymentIntent(paymentIntentId);
      expect(intent!.status).toBe("refunded");
      expect(intent!.amountRefundedMinor).toBe(2500);
    });

    it("should reject refund with invalid payment intent", async () => {
      const result = await service.refundPayment("non_existent_id", 1000);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("NOT_FOUND");
    });

    it("should reject refund with invalid status", async () => {
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.status = "canceled";
      service.paymentIntents.set(paymentIntentId, intent);

      const result = await service.refundPayment(paymentIntentId, 1000);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("INVALID_STATUS");
    });

    it("should reject refund without provider ref", async () => {
      const intent = service.getPaymentIntent(paymentIntentId)!;
      intent.status = "captured";
      intent.providerRef = undefined;
      service.paymentIntents.set(paymentIntentId, intent);

      const result = await service.refundPayment(paymentIntentId, 1000);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("NO_PROVIDER_REF");
    });

    it("should reject refund exceeding captured amount", async () => {
      const result = await service.refundPayment(paymentIntentId, 3000);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("EXCEEDS_CAPTURED");
      expect(result.refundedAmountMinor).toBe(0);
    });

    it("should reject refund with zero amount", async () => {
      const result = await service.refundPayment(paymentIntentId, 0);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("INVALID_AMOUNT");
    });
  });

  describe("idempotency: replay of operations", () => {
    it("should prevent double-charge via idempotency key on authorize", async () => {
      createValidReservation();
      createValidSlot();

      const idempotencyKey = `key_${Date.now()}`;

      const createResult = await service.createPaymentIntent(
        createPaymentIntentInput({ idempotencyKey })
      );

      const firstAuth = await service.authorizePayment(createResult.id, "https://example.com/callback", "test@example.com", "Test User");
      expect(firstAuth.success).toBe(true);

      // Same idempotency key, second authorization should not call provider
      const secondAuth = await service.authorizePayment(createResult.id, "https://example.com/callback", "test@example.com", "Test User");
      expect(secondAuth.success).toBe(true);

      // Provider should have been called only once
      const authCount = (provider as InMemoryPaymentProvider & PaymentProviderInternals).authorized.size;
      expect(authCount).toBe(1);
    });

    it("should prevent double-capture via idempotency key", async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());

      await service.authorizePayment(createResult.id, "https://example.com/callback", "test@example.com", "Test User");

      // First capture
      const firstCapture = await service.capturePayment(createResult.id);
      expect(firstCapture.success).toBe(true);

      // Same idempotency key, second capture should not call provider
      const secondCapture = await service.capturePayment(createResult.id);
      expect(secondCapture.success).toBe(true);

      // Provider should have been called only once
      const captureCount = (provider as InMemoryPaymentProvider & PaymentProviderInternals).captured.size;
      expect(captureCount).toBe(1);
    });
  });

  describe("events", () => {
    it("should record events for all operations", async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());

      // Should have created event
      let events = service.getRecordedEvents();
      expect(events.some((e) => e.type === "booking.payment.intent.created")).toBe(true);

      await service.authorizePayment(createResult.id, "https://example.com/callback", "test@example.com", "Test User");
      // Should have authorized event
      events = service.getRecordedEvents();
      expect(events.some((e) => e.type === "booking.payment.intent.authorized")).toBe(true);

      await service.capturePayment(createResult.id);
      // Should have captured event
      events = service.getRecordedEvents();
      expect(events.some((e) => e.type === "booking.payment.intent.captured")).toBe(true);
    });
  });

  describe("cancellation window expiration", () => {
    it("should expire authorized payment after cancellation window", async () => {
      createValidReservation();
      createValidSlot();
      // Override slot with 10 minute cancellation window AFTER creating base slot
      validation.addSlot({
        id: "slot_456",
        price: 25,
        currency: "EUR",
        startTime: "2026-12-01T10:00:00Z",
        endTime: "2026-12-01T11:00:00Z",
        cancellationWindowMinutes: 10,
      });

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());

      await service.authorizePayment(createResult.id, "https://example.com/callback", "test@example.com", "Test User");

      // Fast-forward time - use cast to access private paymentIntents for testing
      const intent = service.getPaymentIntent(createResult.id)!;
      intent.authorizedAt = new Date(Date.now() - 11 * 60 * 1000).toISOString(); // 11 minutes ago
      (service as BookingPaymentService & BookingPaymentServiceInternals).paymentIntents.set(createResult.id, intent);

      // Expire stale intents
      const expiredCount = await service.expireStaleIntents();

      expect(expiredCount).toBe(1);

      const updatedIntent = service.getPaymentIntent(createResult.id);
      expect(updatedIntent!.status).toBe("canceled");
    });

    it("should not expire payment before cancellation window", async () => {
      createValidReservation();
      createValidSlot();

      const createResult = await service.createPaymentIntent(createPaymentIntentInput());

      await service.authorizePayment(createResult.id, "https://example.com/callback", "test@example.com", "Test User");

      // Fast-forward less than window
      const intent = service.getPaymentIntent(createResult.id)!;
      intent.authorizedAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      service.paymentIntents.set(createResult.id, intent);

      const expiredCount = await service.expireStaleIntents();

      expect(expiredCount).toBe(0);
    });
  });
});
