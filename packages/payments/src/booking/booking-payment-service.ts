/**
 * @mosaix/payments — Booking Payment Service
 *
 * Core business logic for processing payments on booking reservations.
 * Handles idempotency, signature verification, authorization, capture,
 * cancellation, and refunds with booking-specific rules (time-slot
 * reservations, cancellation windows, discounts).
 */

import * as crypto from "node:crypto";
import { validateClientTimestamp } from "@mosaix/core";
import type {
  BookingPaymentIntent,
  BookingPaymentStatus,
  BookingPaymentSigningPayload,
  CreateBookingPaymentIntentInput,
  BookingPaymentAuthorizationResult,
  BookingPaymentCaptureResult,
  BookingPaymentCancelResult,
  BookingPaymentRefundResult,
  BookingPaymentProviderPort,
  BookingPaymentValidationPort,
  BookingPaymentIdempotencyPort,
  BookingPaymentSignaturePort,
  BookingPaymentEvent,
  BookingPaymentEventType,
} from "@mosaix/contracts";

/**
 * Default cancellation window (15 minutes) if not specified on slot.
 */
const DEFAULT_CANCELLATION_WINDOW_MINUTES = 15;

/**
 * Canonical JSON serialization for signing payload.
 * Fields MUST be in the exact order defined in BookingPaymentSigningPayload.
 * Kept local on purpose: the field order is part of the signed contract and
 * differs from the sorted-key canonicalization used elsewhere.
 */
function canonicalizeSigningPayload(payload: BookingPaymentSigningPayload): string {
  return JSON.stringify({
    reservationId: payload.reservationId,
    slotId: payload.slotId,
    customerId: payload.customerId,
    amountMinor: payload.amountMinor,
    currency: payload.currency,
    idempotencyKey: payload.idempotencyKey,
    clientTimestamp: payload.clientTimestamp,
  });
}

/**
 * Current ISO timestamp.
 */
function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Generate a unique payment intent ID.
 */
function generatePaymentIntentId(): string {
  return `pi_${crypto.randomUUID()}`;
}

/**
 * Generate a unique event ID.
 */
function generateEventId(): string {
  return `evt_${crypto.randomUUID()}`;
}

/**
 * State machine for payment intent status transitions.
 */
const VALID_TRANSITIONS: Record<BookingPaymentStatus, readonly BookingPaymentStatus[]> = {
  requires_payment_method: ["requires_confirmation", "canceled", "failed"],
  requires_confirmation: ["processing", "canceled", "failed"],
  processing: ["authorized", "failed"],
  authorized: ["captured", "canceled", "failed"],
  captured: ["partially_refunded", "refunded"],
  canceled: [],
  partially_refunded: ["refunded"],
  refunded: [],
  failed: [],
};

/**
 * Check if a status transition is valid.
 */
function canTransition(from: BookingPaymentStatus, to: BookingPaymentStatus): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Booking Payment Service — core business logic.
 */
export class BookingPaymentService {
  private paymentIntents = new Map<string, BookingPaymentIntent>();
  private events: BookingPaymentEvent[] = [];
  // Track operation idempotency keys for replay protection on authorize/capture
  private operationIdempotencyKeys = new Map<string, string>(); // key -> operationId

  constructor(
    private readonly provider: BookingPaymentProviderPort,
    private readonly validation: BookingPaymentValidationPort,
    private readonly idempotency: BookingPaymentIdempotencyPort,
    private readonly signature: BookingPaymentSignaturePort,
  ) {}

  /**
   * Get all recorded events (for testing/observability).
   */
  getRecordedEvents(): readonly BookingPaymentEvent[] {
    return [...this.events];
  }

  /**
   * Record a domain event.
   */
  private recordEvent(type: BookingPaymentEventType, aggregateId: string, payload: Record<string, unknown>): void {
    this.events.push({
      id: generateEventId(),
      type,
      aggregateId,
      payload,
      occurredAt: nowIso(),
    });
  }

  /**
   * Create a new payment intent for a booking reservation.
   * Validates reservation, computes discounts, verifies signature, checks idempotency.
   */
  async createPaymentIntent(input: CreateBookingPaymentIntentInput): Promise<BookingPaymentIntent> {
    // 1. Idempotency check
    const existingIntentId = await this.idempotency.checkIdempotencyKey(input.idempotencyKey);
    if (existingIntentId) {
      throw new Error(`Idempotency key already used for payment intent [${existingIntentId}]`);
    }

    // 2. Validate client timestamp (replay protection)
    const tsValidation = validateClientTimestamp(input.clientTimestamp);
    if (!tsValidation.valid) {
      throw new Error(tsValidation.error);
    }

    // 3. Verify signature
    const signingPayload: BookingPaymentSigningPayload = {
      reservationId: input.reservationId,
      slotId: input.slotId,
      customerId: input.customerId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      idempotencyKey: input.idempotencyKey,
      clientTimestamp: input.clientTimestamp,
    };
    const canonicalPayload = canonicalizeSigningPayload(signingPayload);
    const sigVerification = await this.signature.verifySignature({
      payload: signingPayload,
      signature: input.signature,
      algorithm: input.algorithm,
      keyId: input.keyId,
    });
    if (!sigVerification.valid) {
      throw new Error("Invalid signature");
    }

    // 4. Validate reservation and get slot details
    const validationResult = await this.validation.validateReservation({
      reservationId: input.reservationId,
      slotId: input.slotId,
      customerId: input.customerId,
    });
    if (!validationResult.valid) {
      throw new Error(validationResult.errorMessage ?? "Reservation validation failed");
    }
    const { reservation } = validationResult;

    // 5. Compute discount
    const discountResult = await this.validation.computeDiscount({
      reservationId: input.reservationId,
      slotId: input.slotId,
      customerId: input.customerId,
      baseAmountMinor: input.amountMinor,
    });

    // 6. Determine final amount (base - discount + any additional from input)
    const discountMinor = input.discountMinor ?? discountResult.discountMinor;
    const finalAmountMinor = Math.max(0, input.amountMinor - discountMinor);

    // 7. Determine cancellation window
    const cancellationWindowMinutes =
      input.cancellationWindowMinutes ??
      reservation?.slot?.cancellationWindowMinutes ??
      DEFAULT_CANCELLATION_WINDOW_MINUTES;

    // 8. Create payment intent
    const paymentIntent: BookingPaymentIntent = {
      id: generatePaymentIntentId(),
      reservationId: input.reservationId,
      slotId: input.slotId,
      customerId: input.customerId,
      amountMinor: finalAmountMinor,
      currency: input.currency,
      status: "requires_payment_method",
      idempotencyKey: input.idempotencyKey,
      signature: input.signature,
      keyId: input.keyId,
      algorithm: input.algorithm,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      amountCapturedMinor: 0,
      amountRefundedMinor: 0,
      cancellationWindowMinutes,
      discountMinor,
      metadata: input.metadata,
    };

    // 9. Store idempotency key
    await this.idempotency.storeIdempotencyKey(input.idempotencyKey, paymentIntent.id);

    // 10. Store payment intent
    this.paymentIntents.set(paymentIntent.id, paymentIntent);

    // 11. Record event
    this.recordEvent("booking.payment.intent.created", paymentIntent.id, {
      paymentIntentId: paymentIntent.id,
      reservationId: paymentIntent.reservationId,
      slotId: paymentIntent.slotId,
      customerId: paymentIntent.customerId,
      amountMinor: paymentIntent.amountMinor,
      currency: paymentIntent.currency,
    });

    return paymentIntent;
  }

  /**
   * Authorize (hold) payment for a payment intent.
   * Transitions: requires_payment_method -> requires_confirmation -> processing -> authorized
   */
  async authorizePayment(paymentIntentId: string, returnUrl: string, customerEmail: string, customerName: string): Promise<BookingPaymentAuthorizationResult> {
    const intent = this.paymentIntents.get(paymentIntentId);
    if (!intent) {
      return {
        success: false,
        paymentIntent: {} as BookingPaymentIntent,
        errorCode: "NOT_FOUND",
        errorMessage: `Payment intent [${paymentIntentId}] not found`,
      };
    }

    // Idempotency replay protection for authorize operation - check FIRST before status validation
    const authorizeIdempotencyKey = `${intent.idempotencyKey}:authorize`;
    if (this.operationIdempotencyKeys.has(authorizeIdempotencyKey)) {
      // Replay detected - return success without calling provider
      return {
        success: true,
        paymentIntent: intent,
        redirectUrl: `${returnUrl}?payment_id=${intent.providerRef}&status=authorized`,
      };
    }

    // Validate current status
    if (!canTransition(intent.status, "requires_confirmation")) {
      return {
        success: false,
        paymentIntent: intent,
        errorCode: "INVALID_STATUS",
        errorMessage: `Cannot authorize payment in status [${intent.status}]`,
      };
    }

    // Transition to requires_confirmation
    intent.status = "requires_confirmation";
    intent.updatedAt = nowIso();

    // Transition to processing
    if (!canTransition(intent.status, "processing")) {
      return {
        success: false,
        paymentIntent: intent,
        errorCode: "INVALID_STATUS",
        errorMessage: `Cannot process payment in status [${intent.status}]`,
      };
    }
    intent.status = "processing";
    intent.updatedAt = nowIso();

    // Call provider to authorize
    const providerResult = await this.provider.authorize({
      paymentIntentId: intent.id,
      amountMinor: intent.amountMinor,
      currency: intent.currency,
      idempotencyKey: intent.idempotencyKey,
      returnUrl,
      customerEmail,
      customerName,
    });

    if (!providerResult.success) {
      intent.status = "failed";
      intent.failedAt = nowIso();
      intent.updatedAt = nowIso();
      intent.providerRef = providerResult.providerRef;

      this.recordEvent("booking.payment.intent.failed", intent.id, {
        paymentIntentId: intent.id,
        errorCode: providerResult.errorCode,
        errorMessage: providerResult.errorMessage,
      });

      return {
        success: false,
        paymentIntent: intent,
        errorCode: providerResult.errorCode,
        errorMessage: providerResult.errorMessage,
      };
    }

    // Success - record idempotency key for replay protection
    this.operationIdempotencyKeys.set(authorizeIdempotencyKey, intent.id);

    // Success - transition to authorized
    intent.status = "authorized";
    intent.authorizedAt = nowIso();
    intent.updatedAt = nowIso();
    intent.providerRef = providerResult.providerRef;

    this.recordEvent("booking.payment.intent.authorized", intent.id, {
      paymentIntentId: intent.id,
      providerRef: providerResult.providerRef,
      amountMinor: intent.amountMinor,
    });

    return {
      success: true,
      paymentIntent: intent,
      redirectUrl: providerResult.redirectUrl,
    };
  }

  /**
   * Capture a previously authorized payment.
   * Transitions: authorized -> captured
   */
  async capturePayment(paymentIntentId: string): Promise<BookingPaymentCaptureResult> {
    const intent = this.paymentIntents.get(paymentIntentId);
    if (!intent) {
      return {
        success: false,
        paymentIntent: {} as BookingPaymentIntent,
        errorCode: "NOT_FOUND",
        errorMessage: `Payment intent [${paymentIntentId}] not found`,
      };
    }

    // Idempotency replay protection for capture operation - check FIRST before status validation
    const captureIdempotencyKey = `${intent.idempotencyKey}:capture`;
    if (this.operationIdempotencyKeys.has(captureIdempotencyKey)) {
      // Replay detected - return success without calling provider
      return {
        success: true,
        paymentIntent: intent,
      };
    }

    if (!canTransition(intent.status, "captured")) {
      return {
        success: false,
        paymentIntent: intent,
        errorCode: "INVALID_STATUS",
        errorMessage: `Cannot capture payment in status [${intent.status}]`,
      };
    }

    if (!intent.providerRef) {
      return {
        success: false,
        paymentIntent: intent,
        errorCode: "NO_PROVIDER_REF",
        errorMessage: "Payment not authorized (missing provider reference)",
      };
    }

    // Call provider to capture
    const providerResult = await this.provider.capture({
      paymentIntentId: intent.id,
      providerRef: intent.providerRef,
      amountMinor: intent.amountMinor,
      idempotencyKey: intent.idempotencyKey,
    });

    if (!providerResult.success) {
      intent.status = "failed";
      intent.failedAt = nowIso();
      intent.updatedAt = nowIso();

      this.recordEvent("booking.payment.intent.failed", intent.id, {
        paymentIntentId: intent.id,
        errorCode: providerResult.errorCode,
        errorMessage: providerResult.errorMessage,
      });

      return {
        success: false,
        paymentIntent: intent,
        errorCode: providerResult.errorCode,
        errorMessage: providerResult.errorMessage,
      };
    }

    // Success - record idempotency key for replay protection
    this.operationIdempotencyKeys.set(captureIdempotencyKey, intent.id);

    // Success - transition to captured
    intent.status = "captured";
    intent.capturedAt = nowIso();
    intent.updatedAt = nowIso();
    intent.amountCapturedMinor = intent.amountMinor;

    // Confirm reservation as paid
    await this.validation.confirmReservationPaid(intent.reservationId);

    this.recordEvent("booking.payment.intent.captured", intent.id, {
      paymentIntentId: intent.id,
      amountCapturedMinor: intent.amountCapturedMinor,
    });

    return {
      success: true,
      paymentIntent: intent,
    };
  }

  /**
   * Cancel/void an authorized but not captured payment.
   * Transitions: requires_payment_method/requires_confirmation/authorized -> canceled
   */
  async cancelPayment(paymentIntentId: string): Promise<BookingPaymentCancelResult> {
    const intent = this.paymentIntents.get(paymentIntentId);
    if (!intent) {
      return {
        success: false,
        paymentIntent: {} as BookingPaymentIntent,
        errorCode: "NOT_FOUND",
        errorMessage: `Payment intent [${paymentIntentId}] not found`,
      };
    }

    if (!canTransition(intent.status, "canceled")) {
      return {
        success: false,
        paymentIntent: intent,
        errorCode: "INVALID_STATUS",
        errorMessage: `Cannot cancel payment in status [${intent.status}]`,
      };
    }

    // If authorized, void with provider
    if (intent.status === "authorized" && intent.providerRef) {
      const providerResult = await this.provider.void({
        paymentIntentId: intent.id,
        providerRef: intent.providerRef,
        idempotencyKey: intent.idempotencyKey,
      });

      if (!providerResult.success) {
        return {
          success: false,
          paymentIntent: intent,
          errorCode: providerResult.errorCode,
          errorMessage: providerResult.errorMessage,
        };
      }
    }

    // Transition to canceled
    intent.status = "canceled";
    intent.canceledAt = nowIso();
    intent.updatedAt = nowIso();

    // Release slot hold
    await this.validation.releaseSlotHold(intent.reservationId);

    this.recordEvent("booking.payment.intent.canceled", intent.id, {
      paymentIntentId: intent.id,
      previousStatus: intent.status,
    });

    return {
      success: true,
      paymentIntent: intent,
    };
  }

  /**
   * Refund a captured payment (partial or full).
   * Transitions: captured -> partially_refunded -> refunded
   */
  async refundPayment(paymentIntentId: string, amountMinor: number): Promise<BookingPaymentRefundResult> {
    const intent = this.paymentIntents.get(paymentIntentId);
    if (!intent) {
      return {
        success: false,
        paymentIntent: {} as BookingPaymentIntent,
        refundedAmountMinor: 0,
        errorCode: "NOT_FOUND",
        errorMessage: `Payment intent [${paymentIntentId}] not found`,
      };
    }

    if (intent.status !== "captured" && intent.status !== "partially_refunded") {
      return {
        success: false,
        paymentIntent: intent,
        refundedAmountMinor: 0,
        errorCode: "INVALID_STATUS",
        errorMessage: `Cannot refund payment in status [${intent.status}]`,
      };
    }

    if (!intent.providerRef) {
      return {
        success: false,
        paymentIntent: intent,
        refundedAmountMinor: 0,
        errorCode: "NO_PROVIDER_REF",
        errorMessage: "Payment not captured (missing provider reference)",
      };
    }

    const maxRefundable = intent.amountCapturedMinor - intent.amountRefundedMinor;
    if (amountMinor <= 0) {
      return {
        success: false,
        paymentIntent: intent,
        refundedAmountMinor: 0,
        errorCode: "INVALID_AMOUNT",
        errorMessage: `Refund amount [${amountMinor}] must be positive`,
      };
    }
    if (amountMinor > maxRefundable) {
      return {
        success: false,
        paymentIntent: intent,
        refundedAmountMinor: 0,
        errorCode: "EXCEEDS_CAPTURED",
        errorMessage: `Refund amount [${amountMinor}] exceeds max refundable [${maxRefundable}]`,
      };
    }

    // Call provider to refund
    const refundIdempotencyKey = `${intent.idempotencyKey}_refund_${Date.now()}`;
    const providerResult = await this.provider.refund({
      paymentIntentId: intent.id,
      providerRef: intent.providerRef,
      amountMinor,
      idempotencyKey: refundIdempotencyKey,
    });

    if (!providerResult.success) {
      return {
        success: false,
        paymentIntent: intent,
        refundedAmountMinor: 0,
        errorCode: providerResult.errorCode,
        errorMessage: providerResult.errorMessage,
      };
    }

    // Update intent
    intent.amountRefundedMinor += providerResult.refundedAmountMinor;
    intent.updatedAt = nowIso();

    if (intent.amountRefundedMinor >= intent.amountCapturedMinor) {
      intent.status = "refunded";
    } else {
      intent.status = "partially_refunded";
    }

    this.recordEvent("booking.payment.intent.refunded", intent.id, {
      paymentIntentId: intent.id,
      refundedAmountMinor: providerResult.refundedAmountMinor,
      totalRefundedMinor: intent.amountRefundedMinor,
    });

    return {
      success: true,
      paymentIntent: intent,
      refundedAmountMinor: providerResult.refundedAmountMinor,
    };
  }

  /**
   * Get a payment intent by ID.
   */
  getPaymentIntent(id: string): BookingPaymentIntent | undefined {
    return this.paymentIntents.get(id);
  }

  /**
   * Get a payment intent by idempotency key.
   */
  async getPaymentIntentByIdempotencyKey(key: string): Promise<BookingPaymentIntent | null> {
    const intentId = await this.idempotency.checkIdempotencyKey(key);
    if (!intentId) return null;
    return this.paymentIntents.get(intentId) ?? null;
  }

  /**
   * Handle provider webhook (e.g., payment succeeded/failed async).
   */
  async handleWebhook(signature: string, payload: unknown): Promise<{ success: boolean; processed: boolean }> {
    if (!this.provider.verifyWebhook(signature, payload)) {
      return { success: false, processed: false };
    }

    // Webhook handling would depend on provider-specific payload structure
    // This is a placeholder for provider-specific implementations
    this.recordEvent("booking.payment.webhook.received", "webhook", {
      payload,
    });

    return { success: true, processed: true };
  }

  /**
   * Check and expire payment intents past their cancellation window.
   * Should be called periodically (e.g., by a cron job).
   */
  async expireStaleIntents(): Promise<number> {
    const now = Date.now();
    let expiredCount = 0;

    for (const intent of this.paymentIntents.values()) {
      if (intent.status === "authorized" && intent.authorizedAt) {
        const authorizedAt = new Date(intent.authorizedAt).getTime();
        const windowMs = (intent.cancellationWindowMinutes ?? DEFAULT_CANCELLATION_WINDOW_MINUTES) * 60 * 1000;

        if (now - authorizedAt > windowMs) {
          await this.cancelPayment(intent.id);
          expiredCount++;
        }
      }
    }

    return expiredCount;
  }
}