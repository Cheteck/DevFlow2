/**
 * @mosaix/server — Subscription Payment Service
 *
 * Core service for subscription recurring billing, proration, and renewal logic.
 * Implements idempotence via idempotency keys and enforces security through signed requests.
 */

import {
  type SubscriptionPaymentIntent,
  type SubscriptionPaymentSigningPayload,
  type CreateSubscriptionPaymentIntentInput,
  type SubscriptionPaymentAuthorizationResult,
  type SubscriptionPaymentCaptureResult,
  type SubscriptionRenewalResult,
  type SubscriptionCancellationResult,
  type ProrationDetails,
  type SubscriptionPaymentProviderPort,
  type SubscriptionPaymentValidationPort,
  type SubscriptionPaymentIdempotencyPort,
  type SubscriptionPaymentSignaturePort,
  type SubscriptionBillingPeriod,
  type SubscriptionPaymentEventType,
} from "@mosaix/contracts";

/** Default configuration for the subscription payment service. */
export interface SubscriptionPaymentServiceConfig {
  /** Provider adapter for payment processing. */
  provider: SubscriptionPaymentProviderPort;
  /** Validation port for subscription/plan business rules. */
  validation: SubscriptionPaymentValidationPort;
  /** Idempotency key storage. */
  idempotency: SubscriptionPaymentIdempotencyPort;
  /** Signature verification port. */
  signatures: SubscriptionPaymentSignaturePort;
  /** Maximum clock skew for timestamp validation (default: 5 minutes). */
  maxClockSkewMs?: number;
  /** Default return URL for 3DS redirects. */
  defaultReturnUrl: string;
  /** Service name for event publishing. */
  serviceName?: string;
}

/** Internal state for a payment intent being processed. */
interface PaymentIntentState extends SubscriptionPaymentIntent {
  /** Internal flag for tracking if this is a renewal. */
  isRenewal: boolean;
  /** Attempt count for retries. */
  attemptCount: number;
}

/** Result of signature verification with details. */
interface SignatureVerificationResult {
  valid: boolean;
  error?: string;
}

/** Event published by the service. */
interface ServiceEvent {
  id: string;
  type: SubscriptionPaymentEventType;
  aggregateId: string;
  payload: Record<string, unknown>;
  occurredAt: string;
}

/**
 * Core Subscription Payment Service.
 * Handles recurring billing, proration, renewal, and secure payment processing.
 */
export class SubscriptionPaymentService {
  private readonly config: Required<SubscriptionPaymentServiceConfig>;
  private readonly eventHandlers: Map<
    SubscriptionPaymentEventType,
    Array<(event: ServiceEvent) => void | Promise<void>>
  > = new Map();
  /**
   * Volatile intent store.
   *
   * Placeholder until a persistent `SubscriptionPaymentIntentRepository` port is
   * wired. It keeps the authorize → capture → renewal flow and idempotent replay
   * functional in-process; swap it for a database-backed store in production.
   */
  private readonly intents = new Map<string, SubscriptionPaymentIntent>();

  constructor(config: SubscriptionPaymentServiceConfig) {
    this.config = {
      maxClockSkewMs: config.maxClockSkewMs ?? 5 * 60 * 1000,
      serviceName: config.serviceName ?? "subscription-payment",
      provider: config.provider,
      validation: config.validation,
      idempotency: config.idempotency,
      signatures: config.signatures,
      defaultReturnUrl: config.defaultReturnUrl,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Public API: Payment Intent Creation
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Create a new subscription payment intent (initial payment or renewal).
   * Validates signature, checks idempotency, and creates the intent.
   */
  async createPaymentIntent(
    input: CreateSubscriptionPaymentIntentInput
  ): Promise<SubscriptionPaymentAuthorizationResult> {
    // 1. Verify signature
    const sigResult = await this.verifySignature(input);
    if (!sigResult.valid) {
      return this.failedAuthResult(
        input,
        "INVALID_SIGNATURE",
        sigResult.error || "Signature verification failed"
      );
    }

    // 2. Check timestamp freshness (replay protection)
    const timestampValid = this.validateTimestamp(input.clientTimestamp);
    if (!timestampValid) {
      return this.failedAuthResult(
        input,
        "TIMESTAMP_EXPIRED",
        "Request timestamp is too old or in the future (max 5 minutes skew)"
      );
    }

    // 3. Check idempotency key
    const existingIntentId = await this.config.idempotency.checkIdempotencyKey(
      input.idempotencyKey
    );
    if (existingIntentId) {
      // Replay detected - return existing intent
      const existing = await this.getPaymentIntent(existingIntentId);
      if (existing) {
        return {
          success: true,
          paymentIntent: existing,
          redirectUrl: undefined,
          errorCode: undefined,
          errorMessage: undefined,
        };
      }
    }

    // 4. Validate subscription and billing period
    const validation = await this.config.validation.validateSubscription({
      subscriptionId: input.subscriptionId,
      customerId: input.customerId,
      planId: input.planId,
      billingCycle: input.billingCycle,
    });

    if (!validation.valid) {
      return this.failedAuthResult(
        input,
        validation.errorCode || "INVALID_SUBSCRIPTION",
        validation.errorMessage || "Subscription validation failed"
      );
    }

    const subscription = validation.subscription!;

    // 5. Validate billing period dates
    const periodValidation = await this.config.validation.validateBillingPeriodDates({
      subscriptionId: input.subscriptionId,
      billingPeriodStart: input.billingPeriodStart,
      billingPeriodEnd: input.billingPeriodEnd,
      existingPeriodStart: subscription.currentPeriodStart,
      existingPeriodEnd: subscription.currentPeriodEnd,
    });

    if (!periodValidation.valid) {
      return this.failedAuthResult(
        input,
        "INVALID_BILLING_PERIOD",
        periodValidation.overlapping
          ? "Billing period overlaps with existing period"
          : "Invalid billing period dates"
      );
    }

    // 6. Compute amount (apply proration if applicable)
    let amountMinor = input.amountMinor;
    let prorationDetails: ProrationDetails | undefined = input.prorationDetails;

    if (input.prorationDetails && !input.excludeTrialDays) {
      // Verify proration amount matches expected
      // Le port computeProration n'accepte que upgrade/downgrade. Les motifs
      // plus larges (trial_end, plan_change) sont résolus par les montants.
      const oldValueMinor = subscription.plan?.amountMinor || input.amountMinor;
      const declaredReason = input.prorationDetails.prorationReason;
      const prorationReason =
        declaredReason === "downgrade" ||
        (declaredReason !== "upgrade" && input.amountMinor < oldValueMinor)
          ? "downgrade"
          : "upgrade";

      const expectedProration = await this.config.validation.computeProration({
        subscriptionId: input.subscriptionId,
        customerId: input.customerId,
        oldPlanId: input.prorationDetails.oldPlanId || input.planId,
        newPlanId: input.prorationDetails.newPlanId || input.planId,
        oldValueMinor,
        newValueMinor: input.amountMinor,
        billingPeriodEnd: input.billingPeriodEnd,
        prorationReason,
      });

      // Allow small rounding differences (±1 cent)
      if (
        Math.abs(input.prorationDetails.proratedAmountMinor - expectedProration.proratedAmountMinor) >
        1
      ) {
        return this.failedAuthResult(
          input,
          "PRORATION_AMOUNT_MISMATCH",
          `Proration amount ${input.prorationDetails.proratedAmountMinor} does not match expected ${expectedProration.proratedAmountMinor}`
        );
      }

      amountMinor = input.prorationDetails.proratedAmountMinor;
      prorationDetails = {
        ...input.prorationDetails,
        proRatedDays: expectedProration.daysProRated,
      };
    }

    // 7. Create payment intent
    const now = new Date().toISOString();
    const paymentIntentId = `pi_${this.generateId()}`;
    const prn = `prn_${this.generateId()}`;

    const paymentIntent: PaymentIntentState = {
      id: paymentIntentId,
      subscriptionId: input.subscriptionId,
      planId: input.planId,
      billingCycle: input.billingCycle,
      prn,
      customerId: input.customerId,
      amountMinor,
      currency: input.currency,
      status: "pending",
      idempotencyKey: input.idempotencyKey,
      signature: input.signature,
      keyId: input.keyId,
      algorithm: input.algorithm,
      createdAt: now,
      updatedAt: now,
      billingPeriodStart: input.billingPeriodStart,
      billingPeriodEnd: input.billingPeriodEnd,
      daysInPeriod: this.calculateDaysInPeriod(
        input.billingPeriodStart,
        input.billingPeriodEnd
      ),
      amountCapturedMinor: 0,
      amountRefundedMinor: 0,
      isRenewal: input.billingCycle !== "trial",
      attemptCount: 0,
      prorationDetails,
      metadata: input.metadata,
    };

    // 8. Store idempotency key
    await this.config.idempotency.storeIdempotencyKey(
      input.idempotencyKey,
      paymentIntentId
    );

    // 9. Persist intent (in production, this would be a database)
    // For now, we'll rely on the provider to store it
    await this.persistIntent(paymentIntent);

    // 10. Authorize with provider
    const authResult = await this.config.provider.authorize({
      paymentIntentId,
      amountMinor: paymentIntent.amountMinor,
      currency: paymentIntent.currency,
      idempotencyKey: input.idempotencyKey,
      customerId: input.customerId,
      planId: input.planId,
      billingCycle: input.billingCycle,
      returnUrl: this.config.defaultReturnUrl,
      customerEmail: paymentIntent.customerId, // In real impl, fetch email from customer service
      companyName: "MosaiX",
    });

    if (!authResult.success) {
      paymentIntent.status = "failed";
      paymentIntent.failedAt = new Date().toISOString();
      await this.persistIntent(paymentIntent);
      await this.emitEvent("subscription.payment.intent.failed", paymentIntentId, {
        ...paymentIntent,
        errorCode: authResult.errorCode,
        errorMessage: authResult.errorMessage,
      });
      return {
        success: false,
        paymentIntent,
        errorCode: authResult.errorCode,
        errorMessage: authResult.errorMessage,
      };
    }

    // 11. Update intent with provider reference
    paymentIntent.status = "processing";
    paymentIntent.authorizedAt = new Date().toISOString();
    paymentIntent.providerRef = authResult.providerRef;
    paymentIntent.updatedAt = new Date().toISOString();
    await this.persistIntent(paymentIntent);

    // 12. Emit event
    await this.emitEvent("subscription.payment.intent.authorized", paymentIntentId, {
      ...paymentIntent,
      redirectUrl: authResult.redirectUrl,
    });

    return {
      success: true,
      paymentIntent,
      redirectUrl: authResult.redirectUrl,
    };
  }

  /**
   * Capture a previously authorized subscription payment.
   */
  async capturePayment(
    paymentIntentId: string,
    idempotencyKey: string
  ): Promise<SubscriptionPaymentCaptureResult> {
    const intent = await this.getPaymentIntent(paymentIntentId);
    if (!intent) {
      return this.failedCaptureResult(
        paymentIntentId,
        "PAYMENT_INTENT_NOT_FOUND",
        "Payment intent not found"
      );
    }

    if (intent.status !== "processing") {
      return this.failedCaptureResult(
        paymentIntentId,
        "INVALID_STATE",
        `Cannot capture payment in state: ${intent.status}`
      );
    }

    // Check idempotency for capture operation
    const captureIdempotencyKey = `capture:${idempotencyKey}`;
    const existingCapture = await this.config.idempotency.checkIdempotencyKey(
      captureIdempotencyKey
    );
    if (existingCapture) {
      return {
        success: true,
        paymentIntent: intent,
      };
    }

    const captureResult = await this.config.provider.capture({
      paymentIntentId,
      providerRef: intent.providerRef!,
      amountMinor: intent.amountMinor,
      idempotencyKey: captureIdempotencyKey,
      prn: intent.prn,
    });

    if (!captureResult.success) {
      intent.status = "failed";
      intent.failedAt = new Date().toISOString();
      intent.updatedAt = new Date().toISOString();
      await this.persistIntent(intent);
      await this.emitEvent("subscription.payment.intent.failed", paymentIntentId, {
        ...intent,
        errorCode: captureResult.errorCode,
        errorMessage: captureResult.errorMessage,
      });
      return this.failedCaptureResult(
        paymentIntentId,
        captureResult.errorCode || "CAPTURE_FAILED",
        captureResult.errorMessage || "Capture failed"
      );
    }

    // Store capture idempotency
    await this.config.idempotency.storeIdempotencyKey(
      captureIdempotencyKey,
      paymentIntentId
    );

    // Update intent
    intent.status = "succeeded";
    intent.capturedAt = new Date().toISOString();
    intent.amountCapturedMinor = intent.amountMinor;
    intent.updatedAt = new Date().toISOString();
    await this.persistIntent(intent);

    // Mark subscription as paid
    await this.config.validation.markSubscriptionPaid(intent.subscriptionId, paymentIntentId);

    // Emit event
    await this.emitEvent("subscription.payment.intent.captured", paymentIntentId, {
      ...intent,
    });

    return { success: true, paymentIntent: intent };
  }

  /**
   * Process subscription renewal.
   * Creates a new payment intent for the next billing period.
   */
  async processRenewal(
    subscriptionId: string,
    planId: string,
    billingCycle: "monthly" | "yearly",
    customerId: string,
    billingPeriodStart: string,
    billingPeriodEnd: string,
    idempotencyKey: string,
    signature: string,
    keyId: string,
    algorithm: "ed25519" | "ecdsa-p256" | "rsa-pss-4096",
    clientTimestamp: string
  ): Promise<SubscriptionRenewalResult> {
    // Validate subscription is active
    const validation = await this.config.validation.validateSubscription({
      subscriptionId,
      customerId,
      planId,
      billingCycle,
    });

    if (!validation.valid) {
      return {
        success: false,
        paymentIntentId: "",
        prn: "",
        amountChargedMinor: 0,
        prorated: false,
        newStatus: "failed",
        errorCode: validation.errorCode || "INVALID_SUBSCRIPTION",
        errorMessage: validation.errorMessage || "Subscription validation failed",
      };
    }

    const subscription = validation.subscription!;
    const plan = subscription.plan!;

    // Create payment intent for renewal
    const authResult = await this.createPaymentIntent({
      subscriptionId,
      planId,
      billingCycle,
      customerId,
      amountMinor: plan.amountMinor,
      currency: plan.currency as "EUR" | "USD" | "DZD" | "GBP",
      idempotencyKey,
      signature,
      keyId,
      algorithm,
      clientTimestamp,
      billingPeriodStart,
      billingPeriodEnd,
    });

    if (!authResult.success) {
      return {
        success: false,
        paymentIntentId: authResult.paymentIntent.id,
        prn: authResult.paymentIntent.prn,
        amountChargedMinor: 0,
        prorated: false,
        newStatus: authResult.paymentIntent.status,
        errorCode: authResult.errorCode,
        errorMessage: authResult.errorMessage,
      };
    }

    // Auto-capture if authorized (for recurring, often auto-capture)
    const captureResult = await this.capturePayment(
      authResult.paymentIntent.id,
      `capture:${idempotencyKey}`
    );

    if (!captureResult.success) {
      return {
        success: false,
        paymentIntentId: authResult.paymentIntent.id,
        prn: authResult.paymentIntent.prn,
        amountChargedMinor: 0,
        prorated: false,
        newStatus: "failed",
        errorCode: captureResult.errorCode,
        errorMessage: captureResult.errorMessage,
      };
    }

    // Check for proration (if plan changed recently)
    const prorationDetails = authResult.paymentIntent.prorationDetails;
    const prorated = !!prorationDetails;

    return {
      success: true,
      paymentIntentId: authResult.paymentIntent.id,
      prn: authResult.paymentIntent.prn,
      amountChargedMinor: authResult.paymentIntent.amountCapturedMinor,
      prorated,
      prorationDetails,
      newStatus: "succeeded",
    };
  }

  /**
   * Cancel subscription with optional proration refund.
   */
  async cancelSubscription(
    subscriptionId: string,
    customerId: string,
    reason: string,
    finalBillingPeriodEnd?: string
  ): Promise<SubscriptionCancellationResult> {
    const now = new Date().toISOString();
    const periodEnd = finalBillingPeriodEnd || now;

    const result = await this.config.validation.cancelSubscriptionWithProration({
      subscriptionId,
      reason,
      finalBillingPeriodEnd: periodEnd,
    });

    // Emit cancellation event
    await this.emitEvent("subscription.payment.intent.canceled", subscriptionId, {
      subscriptionId,
      cancellationRef: result.cancellationRef,
      proratedRefundMinor: result.proratedRefundMinor,
      finalBillingPeriodEnd: result.finalBillingPeriodEnd,
      canceledAt: result.canceledAt,
    });

    return result;
  }

  /**
   * Refund a captured subscription payment (partial or full).
   */
  async refundPayment(
    paymentIntentId: string,
    amountMinor: number,
    idempotencyKey: string
  ): Promise<{ success: boolean; refundedAmountMinor: number; errorCode?: string; errorMessage?: string }> {
    const intent = await this.getPaymentIntent(paymentIntentId);
    if (!intent) {
      return { success: false, refundedAmountMinor: 0, errorCode: "NOT_FOUND", errorMessage: "Payment intent not found" };
    }

    if (intent.status !== "succeeded") {
      return { success: false, refundedAmountMinor: 0, errorCode: "INVALID_STATE", errorMessage: "Payment not captured" };
    }

    if (amountMinor > intent.amountCapturedMinor - intent.amountRefundedMinor) {
      return { success: false, refundedAmountMinor: 0, errorCode: "AMOUNT_EXCEEDED", errorMessage: "Refund amount exceeds captured amount" };
    }

    const refundIdempotencyKey = `refund:${idempotencyKey}`;
    const existingRefund = await this.config.idempotency.checkIdempotencyKey(refundIdempotencyKey);
    if (existingRefund) {
      // Return existing refund result (would need to fetch from provider)
      return { success: true, refundedAmountMinor: amountMinor };
    }

    const refundResult = await this.config.provider.refund({
      paymentIntentId,
      providerRef: intent.providerRef!,
      amountMinor,
      idempotencyKey: refundIdempotencyKey,
      prn: intent.prn,
    });

    if (!refundResult.success) {
      return {
        success: false,
        refundedAmountMinor: 0,
        errorCode: refundResult.errorCode,
        errorMessage: refundResult.errorMessage,
      };
    }

    await this.config.idempotency.storeIdempotencyKey(refundIdempotencyKey, paymentIntentId);

    intent.amountRefundedMinor += refundResult.refundedAmountMinor;
    if (intent.amountRefundedMinor >= intent.amountCapturedMinor) {
      intent.status = "prorated";
    }
    intent.proratedAt = new Date().toISOString();
    intent.updatedAt = new Date().toISOString();
    await this.persistIntent(intent);

    await this.emitEvent("subscription.payment.intent.prorated", paymentIntentId, {
      ...intent,
      refundedAmountMinor: refundResult.refundedAmountMinor,
    });

    return { success: true, refundedAmountMinor: refundResult.refundedAmountMinor };
  }

  /**
   * Handle webhook from payment provider.
   */
  async handleWebhook(
    provider: string,
    signature: string,
    payload: unknown
  ): Promise<{ success: boolean; eventType?: string }> {
    // Verify webhook signature
    if (!this.config.provider.verifyWebhook(signature, payload)) {
      return { success: false };
    }

    // Process webhook based on provider
    const eventType = this.extractEventType(provider, payload);
    if (!eventType) {
      return { success: false };
    }

    // Emit generic webhook event
    await this.emitEvent("subscription.payment.webhook.received", this.generateId(), {
      provider,
      eventType,
      payload,
    });

    return { success: true, eventType };
  }

  /**
   * Get payment intent by ID.
   */
  async getPaymentIntent(paymentIntentId: string): Promise<SubscriptionPaymentIntent | null> {
    return this.intents.get(paymentIntentId) ?? null;
  }

  /**
   * Calculate next billing period for a subscription.
   */
  calculateNextBillingPeriod(
    currentStart: string,
    billingCycle: "monthly" | "yearly"
  ): { start: string; end: string } {
    const start = new Date(currentStart);
    const nextStart = this.addBillingInterval(start, billingCycle, 1);
    // The period ends one millisecond before the next one starts.
    const end = new Date(nextStart.getTime() - 1);

    return {
      start: start.toISOString(),
      end: end.toISOString(),
    };
  }

  /**
   * Generate billing periods for a subscription (for UI/persistence).
   *
   * Each period is anchored on the subscription start date so that monthly
   * periods stay aligned (Jan 1 → Feb 1 → Mar 1) regardless of month length.
   */
  generateBillingPeriods(
    subscriptionStart: string,
    billingCycle: "monthly" | "yearly",
    periodsToGenerate: number
  ): SubscriptionBillingPeriod[] {
    const periods: SubscriptionBillingPeriod[] = [];
    const anchor = new Date(subscriptionStart);

    for (let i = 0; i < periodsToGenerate; i++) {
      const periodStart = this.addBillingInterval(anchor, billingCycle, i);
      const nextStart = this.addBillingInterval(anchor, billingCycle, i + 1);
      // The period ends one millisecond before the next one starts.
      const periodEnd = new Date(nextStart.getTime() - 1);

      periods.push({
        start: periodStart.toISOString(),
        end: periodEnd.toISOString(),
        startDate: periodStart.toISOString().split("T")[0],
        endDate: periodEnd.toISOString().split("T")[0],
        nextStart: nextStart.toISOString(),
        isProRated: false,
      });
    }

    return periods;
  }

  /**
   * Add whole billing intervals to a date.
   *
   * Uses UTC so results do not depend on the server timezone and clamps the
   * day-of-month (e.g. Jan 31 + 1 month → Feb 28/29) instead of overflowing
   * into the following month.
   */
  private addBillingInterval(
    base: Date,
    billingCycle: "monthly" | "yearly",
    count: number
  ): Date {
    const months = billingCycle === "yearly" ? count * 12 : count;
    return this.addUtcMonths(base, months);
  }

  private addUtcMonths(base: Date, months: number): Date {
    const day = base.getUTCDate();
    const target = new Date(
      Date.UTC(
        base.getUTCFullYear(),
        base.getUTCMonth() + months,
        1,
        base.getUTCHours(),
        base.getUTCMinutes(),
        base.getUTCSeconds(),
        base.getUTCMilliseconds()
      )
    );
    const lastDayOfTargetMonth = new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
    ).getUTCDate();
    target.setUTCDate(Math.min(day, lastDayOfTargetMonth));
    return target;
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Event System
  // ──────────────────────────────────────────────────────────────────────────────

  /** Subscribe to service events. */
  on<T extends SubscriptionPaymentEventType>(
    eventType: T,
    handler: (event: ServiceEvent) => void | Promise<void>
  ): () => void {
    const handlers = this.eventHandlers.get(eventType) || [];
    handlers.push(handler);
    this.eventHandlers.set(eventType, handlers);

    return () => {
      const idx = handlers.indexOf(handler);
      if (idx >= 0) handlers.splice(idx, 1);
    };
  }

  private async emitEvent(
    type: SubscriptionPaymentEventType,
    aggregateId: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    const event: ServiceEvent = {
      id: `evt_${this.generateId()}`,
      type,
      aggregateId,
      payload,
      occurredAt: new Date().toISOString(),
    };

    const handlers = this.eventHandlers.get(type) || [];
    await Promise.all(handlers.map((h) => h(event)));
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Private Helpers
  // ──────────────────────────────────────────────────────────────────────────────

  private async verifySignature(
    input: CreateSubscriptionPaymentIntentInput
  ): Promise<SignatureVerificationResult> {
    const payload: SubscriptionPaymentSigningPayload = {
      subscriptionId: input.subscriptionId,
      planId: input.planId,
      billingCycle: input.billingCycle,
      customerId: input.customerId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      idempotencyKey: input.idempotencyKey,
      clientTimestamp: input.clientTimestamp,
      billingPeriodStart: input.billingPeriodStart,
      billingPeriodEnd: input.billingPeriodEnd,
    };

    try {
      const result = await this.config.signatures.verifySignature({
        payload,
        signature: input.signature,
        algorithm: input.algorithm,
        keyId: input.keyId,
      });

      if (result === false || !result.valid) {
        return { valid: false, error: "Signature verification failed" };
      }
      return { valid: true };
    } catch (error) {
      return { valid: false, error: `Signature verification error: ${error}` };
    }
  }

  private validateTimestamp(clientTimestamp: string): boolean {
    const now = Date.now();
    const clientTime = new Date(clientTimestamp).getTime();
    return Math.abs(now - clientTime) <= this.config.maxClockSkewMs;
  }

  private calculateDaysInPeriod(start: string, end: string): number {
    const startDate = new Date(start);
    const endDate = new Date(end);
    const diffMs = endDate.getTime() - startDate.getTime();
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  }

  private generateId(): string {
    return crypto.randomUUID();
  }

  private failedAuthResult(
    input: CreateSubscriptionPaymentIntentInput,
    errorCode: string,
    errorMessage: string
  ): SubscriptionPaymentAuthorizationResult {
    const now = new Date().toISOString();
    const paymentIntent: SubscriptionPaymentIntent = {
      id: `pi_${this.generateId()}`,
      subscriptionId: input.subscriptionId,
      planId: input.planId,
      billingCycle: input.billingCycle,
      prn: `prn_${this.generateId()}`,
      customerId: input.customerId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      status: "failed",
      idempotencyKey: input.idempotencyKey,
      signature: input.signature,
      keyId: input.keyId,
      algorithm: input.algorithm,
      createdAt: now,
      updatedAt: now,
      failedAt: now,
      billingPeriodStart: input.billingPeriodStart,
      billingPeriodEnd: input.billingPeriodEnd,
      daysInPeriod: this.calculateDaysInPeriod(
        input.billingPeriodStart,
        input.billingPeriodEnd
      ),
      amountCapturedMinor: 0,
      amountRefundedMinor: 0,
      metadata: input.metadata,
    };

    return { success: false, paymentIntent, errorCode, errorMessage };
  }

  private failedCaptureResult(
    paymentIntentId: string,
    errorCode: string,
    errorMessage: string
  ): SubscriptionPaymentCaptureResult {
    return {
      success: false,
      paymentIntent: {
        id: paymentIntentId,
        subscriptionId: "",
        planId: "",
        billingCycle: "monthly",
        prn: "",
        customerId: "",
        amountMinor: 0,
        currency: "EUR",
        status: "failed",
        idempotencyKey: "",
        signature: "",
        keyId: "",
        algorithm: "ed25519",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        billingPeriodStart: new Date().toISOString(),
        billingPeriodEnd: new Date().toISOString(),
        daysInPeriod: 0,
        amountCapturedMinor: 0,
        amountRefundedMinor: 0,
      },
      errorCode,
      errorMessage,
    };
  }

  private async persistIntent(intent: SubscriptionPaymentIntent): Promise<void> {
    this.intents.set(intent.id, intent);
  }

  private extractEventType(
    provider: string,
    payload: unknown
  ): string | undefined {
    // Provider-specific event type extraction
    const p = payload as Record<string, unknown>;
    if (provider === "stripe") return p.type as string;
    if (provider === "satim") return p.eventType as string;
    return undefined;
  }
}

/**
 * Factory function to create a SubscriptionPaymentService with default configuration.
 */
export function createSubscriptionPaymentService(
  config: SubscriptionPaymentServiceConfig
): SubscriptionPaymentService {
  return new SubscriptionPaymentService(config);
}

export default SubscriptionPaymentService;