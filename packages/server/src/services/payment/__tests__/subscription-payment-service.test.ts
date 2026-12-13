/**
 * @mosaix/server — Subscription Payment Service Unit Tests
 *
 * Tests successful payments, idempotence (retries), renewals, proration, and signature security.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SubscriptionPaymentService } from "../subscription-payment-service.js";
import type {
  SubscriptionPaymentProviderPort,
  SubscriptionPaymentValidationPort,
  SubscriptionPaymentIdempotencyPort,
  SubscriptionPaymentSignaturePort,
  SubscriptionPaymentSigningPayload,
  SubscriptionCancellationResult,
} from "@mosaix/contracts";

type AuthorizeInput = Parameters<SubscriptionPaymentProviderPort["authorize"]>[0];
type CaptureInput = Parameters<SubscriptionPaymentProviderPort["capture"]>[0];
type VoidInput = Parameters<SubscriptionPaymentProviderPort["void"]>[0];
type RefundInput = Parameters<SubscriptionPaymentProviderPort["refund"]>[0];
type ValidateSubscriptionInput = Parameters<
  SubscriptionPaymentValidationPort["validateSubscription"]
>[0];
type ComputeProrationInput = Parameters<
  SubscriptionPaymentValidationPort["computeProration"]
>[0];
type ValidateBillingPeriodDatesInput = Parameters<
  SubscriptionPaymentValidationPort["validateBillingPeriodDates"]
>[0];
type CancelSubscriptionWithProrationInput = Parameters<
  SubscriptionPaymentValidationPort["cancelSubscriptionWithProration"]
>[0];
type GetPaymentMethodInput = Parameters<
  SubscriptionPaymentValidationPort["getPaymentMethod"]
>[0];

class MockProvider implements SubscriptionPaymentProviderPort {
  public authorizeCalls = 0;
  public captureCalls = 0;
  public refundCalls = 0;

  async authorize(_input: AuthorizeInput) {
    this.authorizeCalls++;
    return {
      success: true,
      providerRef: `prov_ref_${this.authorizeCalls}`,
    };
  }

  async capture(_input: CaptureInput) {
    this.captureCalls++;
    return { success: true };
  }

  async void(_input: VoidInput) {
    return { success: true };
  }

  async refund(input: RefundInput) {
    this.refundCalls++;
    return { success: true, refundedAmountMinor: input.amountMinor, providerRef: "ref_refund" };
  }

  verifyWebhook(signature: string, _payload: unknown): boolean {
    return signature === "valid_webhook_sig";
  }
}

class MockValidation implements SubscriptionPaymentValidationPort {
  public paidMarked = false;
  public paidMarkedSubscriptionId: string | null = null;
  public canceled = false;

  async validateSubscription(input: ValidateSubscriptionInput) {
    return {
      valid: true,
      subscription: {
        id: input.subscriptionId,
        planId: input.planId,
        customerId: input.customerId,
        status: "active",
        currentPeriodStart: "2026-01-01T00:00:00.000Z",
        currentPeriodEnd: "2026-02-01T00:00:00.000Z",
        trialActive: false,
        plan: {
          id: input.planId,
          name: "Pro Plan",
          amountMinor: 2900,
          currency: "EUR",
          billingCycle: input.billingCycle,
        },
      },
    };
  }

  async computeProration(_input: ComputeProrationInput) {
    return { proratedAmountMinor: 1450, daysProRated: 15 };
  }

  async validateBillingPeriodDates(_input: ValidateBillingPeriodDatesInput) {
    return { valid: true, overlapping: false };
  }

  async markSubscriptionPaid(subscriptionId: string, _paymentIntentId: string) {
    this.paidMarked = true;
    this.paidMarkedSubscriptionId = subscriptionId;
  }

  async markSubscriptionRenewalFailed(_subscriptionId: string, _reason: string) {}

  async cancelSubscriptionWithProration(
    input: CancelSubscriptionWithProrationInput,
  ): Promise<SubscriptionCancellationResult> {
    this.canceled = true;
    return {
      cancellationRef: "cnl_123",
      fullyCanceled: true,
      finalBillingPeriodEnd: input.finalBillingPeriodEnd,
      proratedRefundMinor: 500,
      canceledAt: new Date().toISOString(),
    };
  }

  async getPaymentMethod(_input: GetPaymentMethodInput) {
    return { exists: true, provider: "stripe", providerRef: "pm_123" };
  }
}

class MockIdempotency implements SubscriptionPaymentIdempotencyPort {
  private store = new Map<string, string>();

  async checkIdempotencyKey(key: string): Promise<string | null> {
    return this.store.get(key) || null;
  }

  async storeIdempotencyKey(key: string, paymentIntentId: string): Promise<void> {
    this.store.set(key, paymentIntentId);
  }

  async getSubscriptionIdempotencyKeys(_subscriptionId: string): Promise<string[]> {
    return Array.from(this.store.keys());
  }
}

class MockSignature implements SubscriptionPaymentSignaturePort {
  async verifySignature(input: {
    payload: SubscriptionPaymentSigningPayload;
    signature: string;
    algorithm: "ed25519" | "ecdsa-p256" | "rsa-pss-4096";
    keyId: string;
  }) {
    if (input.signature === "invalid_signature") {
      return { valid: false, keyId: input.keyId };
    }
    return { valid: true, keyId: input.keyId };
  }

  async getPublicKey(_keyId: string) {
    return { algorithm: "ed25519", publicKey: "pub_key_mock" };
  }
}

describe("SubscriptionPaymentService", () => {
  let service: SubscriptionPaymentService;
  let provider: MockProvider;
  let validation: MockValidation;
  let idempotency: MockIdempotency;
  let signatures: MockSignature;

  beforeEach(() => {
    provider = new MockProvider();
    validation = new MockValidation();
    idempotency = new MockIdempotency();
    signatures = new MockSignature();

    service = new SubscriptionPaymentService({
      provider,
      validation,
      idempotency,
      signatures,
      defaultReturnUrl: "https://mosaix.io/return",
    });
  });

  it("should successfully process a subscription payment intent and authorize", async () => {
    const input = {
      subscriptionId: "sub_123",
      planId: "plan_pro",
      billingCycle: "monthly" as const,
      customerId: "cust_abc",
      amountMinor: 2900,
      currency: "EUR" as const,
      idempotencyKey: "key_idem_001",
      signature: "valid_sig",
      keyId: "key_1",
      algorithm: "ed25519" as const,
      clientTimestamp: new Date().toISOString(),
      billingPeriodStart: "2026-02-01T00:00:00.000Z",
      billingPeriodEnd: "2026-03-01T00:00:00.000Z",
    };

    const result = await service.createPaymentIntent(input);
    expect(result.success).toBe(true);
    // Contract has no "authorized" status: an authorized hold stays "processing"
    // until it is captured (cf. SubscriptionPaymentStatus).
    expect(result.paymentIntent.status).toBe("processing");
    expect(result.paymentIntent.amountMinor).toBe(2900);
    expect(provider.authorizeCalls).toBe(1);
  });

  it("should enforce idempotence by returning the existing intent on retry", async () => {
    const input = {
      subscriptionId: "sub_123",
      planId: "plan_pro",
      billingCycle: "monthly" as const,
      customerId: "cust_abc",
      amountMinor: 2900,
      currency: "EUR" as const,
      idempotencyKey: "key_idem_retry",
      signature: "valid_sig",
      keyId: "key_1",
      algorithm: "ed25519" as const,
      clientTimestamp: new Date().toISOString(),
      billingPeriodStart: "2026-02-01T00:00:00.000Z",
      billingPeriodEnd: "2026-03-01T00:00:00.000Z",
    };

    const first = await service.createPaymentIntent(input);
    expect(first.success).toBe(true);
    expect(provider.authorizeCalls).toBe(1);

    // Retry with the same idempotency key: the stored intent must be returned
    // without triggering a second authorization.
    const second = await service.createPaymentIntent(input);
    expect(second.success).toBe(true);
    expect(second.paymentIntent.id).toBe(first.paymentIntent.id);
    expect(provider.authorizeCalls).toBe(1);

    const keyCheck = await idempotency.checkIdempotencyKey("key_idem_retry");
    expect(keyCheck).toBe(first.paymentIntent.id);
  });

  it("should reject requests with invalid signature", async () => {
    const input = {
      subscriptionId: "sub_123",
      planId: "plan_pro",
      billingCycle: "monthly" as const,
      customerId: "cust_abc",
      amountMinor: 2900,
      currency: "EUR" as const,
      idempotencyKey: "key_bad_sig",
      signature: "invalid_signature",
      keyId: "key_1",
      algorithm: "ed25519" as const,
      clientTimestamp: new Date().toISOString(),
      billingPeriodStart: "2026-02-01T00:00:00.000Z",
      billingPeriodEnd: "2026-03-01T00:00:00.000Z",
    };

    const result = await service.createPaymentIntent(input);
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("INVALID_SIGNATURE");
  });

  it("should handle subscription renewal successfully", async () => {
    const renewalResult = await service.processRenewal(
      "sub_123",
      "plan_pro",
      "monthly",
      "cust_abc",
      "2026-03-01T00:00:00.000Z",
      "2026-04-01T00:00:00.000Z",
      "key_renewal_01",
      "valid_sig",
      "key_1",
      "ed25519",
      new Date().toISOString()
    );

    expect(renewalResult.success).toBe(true);
    expect(renewalResult.newStatus).toBe("succeeded");
    expect(renewalResult.amountChargedMinor).toBe(2900);
    expect(provider.authorizeCalls).toBe(1);
    expect(provider.captureCalls).toBe(1);
    expect(validation.paidMarked).toBe(true);
    expect(validation.paidMarkedSubscriptionId).toBe("sub_123");
  });

  it("should calculate billing periods correctly", async () => {
    const periods = service.generateBillingPeriods("2026-01-01T00:00:00.000Z", "monthly", 3);
    expect(periods.length).toBe(3);
    expect(periods[0].startDate).toBe("2026-01-01");
    expect(periods[0].endDate).toBe("2026-01-31");
    expect(periods[1].startDate).toBe("2026-02-01");
    expect(periods[1].endDate).toBe("2026-02-28");
    expect(periods[2].startDate).toBe("2026-03-01");
    expect(periods[2].endDate).toBe("2026-03-31");
    expect(periods[0].nextStart).toBe("2026-02-01T00:00:00.000Z");
  });

  it("should not overflow at end of month", async () => {
    const periods = service.generateBillingPeriods("2026-01-31T00:00:00.000Z", "monthly", 2);
    expect(periods[0].startDate).toBe("2026-01-31");
    // Jan 31 + 1 month is clamped to Feb 28, 2026 (not March 3).
    expect(periods[1].startDate).toBe("2026-02-28");
  });

  it("should compute the next billing period without adding a day", async () => {
    const period = service.calculateNextBillingPeriod("2026-01-01T00:00:00.000Z", "monthly");
    expect(period.start).toBe("2026-01-01T00:00:00.000Z");
    expect(period.end).toBe("2026-01-31T23:59:59.999Z");
  });
});
