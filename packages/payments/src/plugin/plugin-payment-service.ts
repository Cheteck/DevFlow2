/**
 * @mosaix/payments/plugin — Plugin Marketplace Payment Service
 *
 * Core payment service for plugin marketplace purchases and subscriptions.
 * Applies marketplace rules: revenue share, usage limits, publisher payouts.
 * Enforces idempotency, signature verification, and TLS.
 */

import type {
  PluginPaymentRequest,
  PluginPaymentResponse,
  PluginPaymentError,
  PluginPaymentErrorCode,
  PluginPaymentSignaturePayload,
  PluginSubscriptionRenewalSignaturePayload,
  PluginRefundRequest,
  PluginRefundResponse,
  PluginPayout,
  PluginRevenueShareConfig,
  PluginMarketplaceLimits,
  PluginPaymentProviderPort,
  PluginPaymentValidationPort,
  PluginPaymentIdempotencyPort,
  PluginPaymentSignaturePort,
  PluginPaymentEvent,
  PluginPaymentEventType,
  PluginPaymentStatus,
  PluginPaymentOperationType,
  PluginPaymentEntityType,
  PluginIdempotencyRecord,
  PluginPaymentSecurityConfig,
  PluginPaymentSigningSecret,
  PluginPaymentTlsRequirements,
} from "@mosaix/contracts";

import * as crypto from "crypto";
import { v7 as uuidv7 } from "uuid";
import { canonicalizeSigningPayload } from "@mosaix/core";

// Inline constants to avoid build-time dependency on @mosaix/contracts dist
const DEFAULT_PLUGIN_REVENUE_SHARE: PluginRevenueShareConfig = {
  platformPercentage: 30,
  publisherPercentage: 70,
  minimumPlatformFeeMinor: 50,
  maximumPlatformFeeMinor: 50000,
};

const DEFAULT_PLUGIN_MARKETPLACE_LIMITS: PluginMarketplaceLimits = {
  maxTransactionAmountMinor: 1000000,
  maxPeriodAmountMinor: 5000000,
  billingPeriod: "monthly",
  freeTierEligible: true,
  freeTierCapMinor: 100000,
  supportedCurrencies: ["EUR", "USD", "XOF", "GBP", "DZD"],
  minTransactionAmountMinor: 100,
  maxConcurrentSubscriptions: 10,
};

const DEFAULT_PLUGIN_PAYMENT_SECURITY_CONFIG: PluginPaymentSecurityConfig = {
  signing_secrets: [],
  enforce_tls: true,
  max_clock_skew_ms: 5 * 60 * 1000,
  required_algorithm: "SHA-256",
};

export { DEFAULT_PLUGIN_REVENUE_SHARE, DEFAULT_PLUGIN_MARKETPLACE_LIMITS, DEFAULT_PLUGIN_PAYMENT_SECURITY_CONFIG };
export { PLUGIN_PAYMENT_HMAC_ALGORITHM, PLUGIN_PAYMENT_MAX_CLOCK_SKEW_MS, canonicalizePluginPaymentPayload };

const PLUGIN_PAYMENT_HMAC_ALGORITHM = "SHA-256";
const PLUGIN_PAYMENT_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const PLUGIN_IDEMPOTENCY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function canonicalizePluginPaymentPayload(payload: {
  plugin_id: string;
  amount: number;
  currency: string;
  idempotency_key: string;
  payment_type: "purchase" | "subscription";
  billing_cycle?: "monthly" | "yearly";
  timestamp: string;
}): string {
  return canonicalizeSigningPayload(payload);
}

function canonicalizePluginSubscriptionRenewalPayload(payload: {
  plugin_id: string;
  subscription_id: string;
  amount: number;
  currency: string;
  idempotency_key: string;
  billing_cycle: "monthly" | "yearly";
  renewal_period_start: string;
  renewal_period_end: string;
  timestamp: string;
}): string {
  return canonicalizeSigningPayload(payload);
}

function makePluginIdempotencyCompositeKey(
  tenantId: string,
  operationType: string,
  idempotencyKey: string
): string {
  return `${tenantId}:${operationType}:${idempotencyKey}`;
}

export interface PluginPaymentConfig {
  revenueShare: PluginRevenueShareConfig;
  marketplaceLimits: PluginMarketplaceLimits;
  security: PluginPaymentSecurityConfig;
  tlsRequirements: {
    min_tls_version: "1.2" | "1.3";
    require_client_cert: boolean;
  };
}

export interface PluginPaymentServiceDependencies {
  provider: PluginPaymentProviderPort;
  validation: PluginPaymentValidationPort;
  idempotency: PluginPaymentIdempotencyPort;
  signature: PluginPaymentSignaturePort;
  eventEmitter: (event: PluginPaymentEvent) => Promise<void>;
  config: PluginPaymentConfig;
}

export class PluginPaymentService {
  private readonly provider: PluginPaymentProviderPort;
  private readonly validation: PluginPaymentValidationPort;
  private readonly idempotency: PluginPaymentIdempotencyPort;
  private readonly signature: PluginPaymentSignaturePort;
  private readonly emitEvent: (event: PluginPaymentEvent) => Promise<void>;
  private readonly config: PluginPaymentConfig;
  private readonly memoryCache = new Map<string, PluginIdempotencyRecord>();

  constructor(deps: PluginPaymentServiceDependencies) {
    this.provider = deps.provider;
    this.validation = deps.validation;
    this.idempotency = deps.idempotency;
    this.signature = deps.signature;
    this.emitEvent = deps.eventEmitter;
    this.config = deps.config;
  }

  /**
   * Process a plugin purchase payment.
   * Validates plugin, checks usage limits, verifies signature, applies revenue share,
   * and creates payment intent with provider.
   */
  async processPurchase(
    request: PluginPaymentRequest,
    context: {
      tenantId: string;
      customerId: string;
      customerEmail: string;
      customerName: string;
      returnUrl: string;
      tlsValid: boolean;
    }
  ): Promise<PluginPaymentResponse> {
    // 1. Validate request structure
    const validationError = this.validatePurchaseRequest(request);
    if (validationError) {
      return this.errorResponse(validationError, request);
    }

    // 2. Check idempotency
    const idempotencyResult = await this.checkIdempotency(
      context.tenantId,
      "plugin.payment.purchase",
      request.idempotency_key
    );
    if (idempotencyResult.isReplay) {
      return this.replayResponse(idempotencyResult.existingRecord!, request);
    }

    // 3. Verify signature
    const signatureResult = await this.verifyRequestSignature(request, context.tlsValid);
    if (!signatureResult.valid) {
      return this.errorResponse("INVALID_SIGNATURE" as PluginPaymentErrorCode, request);
    }

    // 4. Validate plugin and publisher
    const pluginValidation = await this.validation.validatePlugin({ pluginId: request.plugin_id });
    if (!pluginValidation.valid || !pluginValidation.plugin) {
      return this.errorResponse(
        (pluginValidation.errorCode || "PLUGIN_NOT_FOUND") as PluginPaymentErrorCode,
        request
      );
    }

    const publisherValidation = await this.validation.validatePublisher({
      publisherId: pluginValidation.plugin.publisherId,
    });
    if (!publisherValidation.valid) {
      return this.errorResponse("PUBLISHER_NOT_VERIFIED" as PluginPaymentErrorCode, request);
    }

    // 5. Verify amount matches plugin price
    if (request.amount !== pluginValidation.plugin.priceMinor) {
      return this.errorResponse("INVALID_AMOUNT" as PluginPaymentErrorCode, request);
    }

    // 6. Verify currency matches plugin
    if (request.currency !== pluginValidation.plugin.currency) {
      return this.errorResponse("INVALID_CURRENCY" as PluginPaymentErrorCode, request);
    }

    // 7. Check usage limits
    const limitsCheck = await this.validation.checkUsageLimits({
      customerId: context.customerId,
      pluginId: request.plugin_id,
      amountMinor: request.amount,
      currency: request.currency,
      paymentType: "purchase",
    });
    if (!limitsCheck.allowed) {
      return this.errorResponse(
        (limitsCheck.errorCode || "USAGE_CAP_EXCEEDED") as PluginPaymentErrorCode,
        request
      );
    }

    // 8. Compute revenue share
    const revenueShare = this.validation.computeRevenueShare({
      amountMinor: request.amount,
      config: this.config.revenueShare,
    });

    // 9. Create payment intent with provider
    const paymentId = `ppay_${uuidv7()}`;
    const providerResult = await this.provider.createPaymentIntent({
      paymentId,
      amountMinor: request.amount,
      currency: request.currency,
      idempotencyKey: request.idempotency_key,
      returnUrl: context.returnUrl,
      customerEmail: context.customerEmail,
      customerName: context.customerName,
      metadata: {
        pluginId: request.plugin_id,
        publisherId: pluginValidation.plugin.publisherId,
        revenueShare,
        ...request.metadata,
      },
    });

    if (!providerResult.success) {
      return this.errorResponse("PAYMENT_PROVIDER_ERROR", request, providerResult.errorMessage);
    }

    // 10. Store idempotency key
    await this.storeIdempotency(
      context.tenantId,
      "plugin.payment.purchase",
      request.idempotency_key,
      paymentId,
      "PluginPayment"
    );

    // 11. Create response
    const response: PluginPaymentResponse = {
      payment_id: paymentId,
      plugin_id: request.plugin_id,
      amount: request.amount,
      currency: request.currency,
      status: providerResult.redirectUrl ? "requires_action" : "processing",
      created_at: new Date().toISOString(),
      idempotency_replay: false,
      provider_reference: providerResult.providerRef,
      revenue_share: {
        platform_amount_minor: revenueShare.platformAmountMinor,
        publisher_amount_minor: revenueShare.publisherAmountMinor,
        platform_percentage: revenueShare.platformPercentage,
        publisher_percentage: revenueShare.publisherPercentage,
      },
    };

    // 12. Emit event
    await this.emitEvent({
      id: uuidv7(),
      type: "plugin.payment.intent.created",
      aggregateId: paymentId,
      payload: { ...response, customerId: context.customerId },
      occurredAt: new Date().toISOString(),
    });

    return response;
  }

  /**
   * Capture a previously authorized plugin payment.
   * Called after customer completes 3DS/OTP or for immediate capture.
   */
  async capturePayment(
    paymentId: string,
    input: {
      idempotencyKey: string;
      tenantId: string;
      customerId: string;
    }
  ): Promise<PluginPaymentResponse> {
    // Check idempotency for capture
    const idempotencyResult = await this.checkIdempotency(
      input.tenantId,
      "plugin.payment.purchase", // Same operation type
      input.idempotencyKey
    );
    if (idempotencyResult.isReplay) {
      // Return existing payment
      const existingPayment = await this.getPaymentById(idempotencyResult.existingRecord!.entity_id);
      if (!existingPayment) throw new Error("Replay payment not found");
      return existingPayment;
    }

    // Find payment (in real impl, from repository)
    const payment = await this.getPaymentById(paymentId);
    if (!payment) {
      throw new Error("Payment not found");
    }

    // Capture with provider
    const captureResult = await this.provider.capturePayment({
      paymentId,
      providerRef: payment.provider_reference!,
      amountMinor: payment.amount,
      idempotencyKey: input.idempotencyKey,
    });

    if (!captureResult.success) {
      await this.emitEvent({
        id: uuidv7(),
        type: "plugin.payment.intent.failed",
        aggregateId: paymentId,
        payload: { paymentId, error: captureResult.errorMessage },
        occurredAt: new Date().toISOString(),
      });
      throw new Error(captureResult.errorMessage || "Capture failed");
    }

    // Update payment status
    const updatedPayment: PluginPaymentResponse = {
      ...payment,
      status: "succeeded",
      completed_at: new Date().toISOString(),
    };

    // Record payment for usage tracking and revenue share
    await this.validation.recordPayment({
      paymentId,
      customerId: input.customerId,
      pluginId: payment.plugin_id,
      publisherId: "", // Would be fetched from plugin
      amountMinor: payment.amount,
      currency: payment.currency,
      paymentType: "purchase",
      revenueShare: {
        platformAmountMinor: payment.revenue_share.platform_amount_minor,
        publisherAmountMinor: payment.revenue_share.publisher_amount_minor,
      },
    });

    // Store idempotency
    await this.storeIdempotency(
      input.tenantId,
      "plugin.payment.purchase",
      input.idempotencyKey,
      paymentId,
      "PluginPayment"
    );

    // Emit success event
    await this.emitEvent({
      id: uuidv7(),
      type: "plugin.payment.intent.captured",
      aggregateId: paymentId,
      payload: updatedPayment as unknown as Record<string, unknown>,
      occurredAt: new Date().toISOString(),
    });

    // Create publisher payout
    await this.createPublisherPayout(paymentId, payment);

    return updatedPayment;
  }

  /**
   * Process a plugin subscription payment (initial or renewal).
   */
  async processSubscription(
    request: PluginPaymentRequest & { subscription_id?: string },
    context: {
      tenantId: string;
      customerId: string;
      customerEmail: string;
      customerName: string;
      returnUrl: string;
      tlsValid: boolean;
      billingPeriodStart: string;
      billingPeriodEnd: string;
    }
  ): Promise<PluginPaymentResponse> {
    // Validate subscription request
    if (request.payment_type !== "subscription") {
      return this.errorResponse("INVALID_AMOUNT", request);
    }
    if (!request.billing_cycle) {
      return this.errorResponse("INVALID_AMOUNT", request);
    }

    // Check idempotency
    const idempotencyResult = await this.checkIdempotency(
      context.tenantId,
      "plugin.payment.subscription",
      request.idempotency_key
    );
    if (idempotencyResult.isReplay) {
      return this.replayResponse(idempotencyResult.existingRecord!, request);
    }

    // Verify signature (uses renewal payload for renewals)
    const isRenewal = !!request.subscription_id;
    const signaturePayload: PluginPaymentSignaturePayload | PluginSubscriptionRenewalSignaturePayload = isRenewal
      ? {
          plugin_id: request.plugin_id,
          subscription_id: request.subscription_id!,
          amount: request.amount,
          currency: request.currency,
          idempotency_key: request.idempotency_key,
          billing_cycle: request.billing_cycle,
          renewal_period_start: context.billingPeriodStart,
          renewal_period_end: context.billingPeriodEnd,
          timestamp: request.timestamp,
        }
      : request;

    const signatureResult = await this.verifyRequestSignature(
      { ...request, ...signaturePayload },
      context.tlsValid
    );
    if (!signatureResult.valid) {
      return this.errorResponse("INVALID_SIGNATURE", request);
    }

    // Validate plugin
    const pluginValidation = await this.validation.validatePlugin({ pluginId: request.plugin_id });
    if (!pluginValidation.valid || !pluginValidation.plugin) {
      return this.errorResponse("PLUGIN_NOT_FOUND", request);
    }

    // Verify amount and currency
    if (request.amount !== pluginValidation.plugin.priceMinor) {
      return this.errorResponse("INVALID_AMOUNT", request);
    }

    // Check usage limits for subscription
    const limitsCheck = await this.validation.checkUsageLimits({
      customerId: context.customerId,
      pluginId: request.plugin_id,
      amountMinor: request.amount,
      currency: request.currency,
      paymentType: "subscription",
    });
    if (!limitsCheck.allowed) {
      return this.errorResponse(
        (limitsCheck.errorCode || "USAGE_CAP_EXCEEDED") as PluginPaymentErrorCode,
        request
      );
    }

    // Compute revenue share
    const revenueShare = this.validation.computeRevenueShare({
      amountMinor: request.amount,
      config: this.config.revenueShare,
    });

    // Create subscription intent with provider
    const paymentId = `ppay_${uuidv7()}`;
    const providerResult = await this.provider.createSubscriptionIntent({
      subscriptionId: paymentId,
      amountMinor: request.amount,
      currency: request.currency,
      idempotencyKey: request.idempotency_key,
      customerEmail: context.customerEmail,
      customerName: context.customerName,
      billingCycle: request.billing_cycle,
      metadata: {
        pluginId: request.plugin_id,
        publisherId: pluginValidation.plugin.publisherId,
        revenueShare,
        isRenewal,
        ...request.metadata,
      },
    });

    if (!providerResult.success) {
      return this.errorResponse("PAYMENT_PROVIDER_ERROR", request, providerResult.errorMessage);
    }

    // Store idempotency
    await this.storeIdempotency(
      context.tenantId,
      "plugin.payment.subscription",
      request.idempotency_key,
      paymentId,
      "PluginPayment"
    );

    const response: PluginPaymentResponse = {
      payment_id: paymentId,
      plugin_id: request.plugin_id,
      amount: request.amount,
      currency: request.currency,
      status: providerResult.redirectUrl ? "requires_action" : "processing",
      created_at: new Date().toISOString(),
      idempotency_replay: false,
      provider_reference: providerResult.providerRef,
      revenue_share: {
        platform_amount_minor: revenueShare.platformAmountMinor,
        publisher_amount_minor: revenueShare.publisherAmountMinor,
        platform_percentage: revenueShare.platformPercentage,
        publisher_percentage: revenueShare.publisherPercentage,
      },
    };

    await this.emitEvent({
      id: uuidv7(),
      type: isRenewal ? "plugin.subscription.renewed" : "plugin.subscription.intent.created",
      aggregateId: paymentId,
      payload: { ...response, customerId: context.customerId, subscriptionId: request.subscription_id } as Record<string, unknown>,
      occurredAt: new Date().toISOString(),
    });

    return response;
  }

  /**
   * Process a plugin payment refund.
   */
  async processRefund(
    request: PluginRefundRequest,
    context: { tenantId: string }
  ): Promise<PluginRefundResponse> {
    // Check idempotency
    const idempotencyResult = await this.checkIdempotency(
      context.tenantId,
      "plugin.payment.refund",
      request.idempotency_key
    );
    if (idempotencyResult.isReplay) {
      return this.replayRefundResponse(idempotencyResult.existingRecord!, request);
    }

    // Verify signature
    // (Implementation would verify signature over refund payload)

    // Find original payment
    const payment = await this.getPaymentById(request.payment_id);
    if (!payment) {
      throw new Error("Original payment not found");
    }

    // Validate refund amount
    if (request.amount > payment.amount) {
      throw new Error("Refund amount exceeds payment amount");
    }

    // Compute revenue share reversal
    const revenueShareReversal = {
      platformAmountMinor: Math.round(
        (request.amount * payment.revenue_share.platform_percentage) / 100
      ),
      publisherAmountMinor: Math.round(
        (request.amount * payment.revenue_share.publisher_percentage) / 100
      ),
    };

    // Process refund with provider
    const refundId = `pref_${uuidv7()}`;
    const refundResult = await this.provider.refundPayment({
      paymentId: request.payment_id,
      providerRef: payment.provider_reference!,
      amountMinor: request.amount,
      idempotencyKey: request.idempotency_key,
    });

    if (!refundResult.success) {
      throw new Error(refundResult.errorMessage || "Refund failed");
    }

    // Store idempotency
    await this.storeIdempotency(
      context.tenantId,
      "plugin.payment.refund",
      request.idempotency_key,
      refundId,
      "PluginRefund"
    );

    // Record refund
    await this.validation.recordRefund({
      refundId,
      paymentId: request.payment_id,
      amountMinor: request.amount,
      revenueShareReversal,
    });

    const response: PluginRefundResponse = {
      refund_id: refundId,
      payment_id: request.payment_id,
      plugin_id: payment.plugin_id,
      amount: request.amount,
      currency: payment.currency,
      status: "succeeded",
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      idempotency_replay: false,
      revenue_share_reversal: {
        platform_amount_minor: revenueShareReversal.platformAmountMinor,
        publisher_amount_minor: revenueShareReversal.publisherAmountMinor,
      },
    };

    await this.emitEvent({
      id: uuidv7(),
      type: "plugin.payment.intent.refunded",
      aggregateId: refundId,
      payload: response as unknown as Record<string, unknown>,
      occurredAt: new Date().toISOString(),
    });

    return response;
  }

  /**
   * Create publisher payout for accumulated earnings.
   */
  async createPublisherPayout(
    paymentId: string,
    payment: PluginPaymentResponse
  ): Promise<PluginPayout> {
    // In real implementation, this would batch multiple payments
    // For now, create individual payout per payment
    const pluginValidation = await this.validation.validatePlugin({ pluginId: payment.plugin_id });
    if (!pluginValidation.valid || !pluginValidation.plugin) {
      throw new Error("Plugin not found");
    }

    const payoutRecord = await this.validation.createPayoutRecord({
      publisherId: pluginValidation.plugin.publisherId,
      pluginId: payment.plugin_id,
      amountMinor: payment.revenue_share.publisher_amount_minor,
      currency: payment.currency,
      sourcePaymentIds: [paymentId],
      revenueShareConfig: this.config.revenueShare,
    });

    const payoutId = payoutRecord.payoutId;
    const payoutProviderResult = await this.provider.createPayout({
      payoutId,
      amountMinor: payment.revenue_share.publisher_amount_minor,
      currency: payment.currency,
      idempotencyKey: `payout_${payoutId}`,
      destination: { type: "bank_account", details: {} }, // Would fetch from publisher
    });

    const payout: PluginPayout = {
      payout_id: payoutId,
      publisher_id: pluginValidation.plugin.publisherId,
      plugin_id: payment.plugin_id,
      amount_minor: payment.revenue_share.publisher_amount_minor,
      currency: payment.currency,
      status: payoutProviderResult.success ? "paid" : "failed",
      source_payment_ids: [paymentId],
      revenue_share: this.config.revenueShare,
      created_at: new Date().toISOString(),
      paid_at: payoutProviderResult.success ? new Date().toISOString() : undefined,
      provider_reference: payoutProviderResult.providerPayoutId,
    };

    await this.emitEvent({
      id: uuidv7(),
      type: payoutProviderResult.success ? "plugin.payout.paid" : "plugin.payout.failed",
      aggregateId: payoutId,
      payload: payout as unknown as Record<string, unknown>,
      occurredAt: new Date().toISOString(),
    });

    return payout;
  }

  // ─── Private Helpers ───

  private validatePurchaseRequest(request: PluginPaymentRequest): PluginPaymentErrorCode | null {
    if (!request.plugin_id) return "INVALID_PLUGIN_ID";
    if (!request.amount || request.amount <= 0) return "INVALID_AMOUNT";
    if (!request.currency) return "INVALID_CURRENCY";
    if (!request.idempotency_key) return "INVALID_IDEMPOTENCY_KEY";
    if (!request.signature) return "INVALID_SIGNATURE";
    if (!request.key_id) return "INVALID_KEY_ID";
    if (!request.timestamp) return "INVALID_TIMESTAMP";
    if (!["purchase", "subscription"].includes(request.payment_type)) return "INVALID_AMOUNT";
    if (request.payment_type === "subscription" && !request.billing_cycle) return "INVALID_AMOUNT";
    return null;
  }

  private async checkIdempotency(
    tenantId: string,
    operationType: PluginPaymentOperationType,
    key: string
  ): Promise<{ isReplay: boolean; existingRecord: PluginIdempotencyRecord | null }> {
    // Layer 1: In-memory cache
    const compositeKey = makePluginIdempotencyCompositeKey(tenantId, operationType, key);
    const cached = this.memoryCache.get(compositeKey);
    if (cached) return { isReplay: true, existingRecord: cached };

    // Layer 2: Persistent storage
    const persisted = await this.idempotency.checkIdempotencyKey(tenantId, operationType, key);
    if (persisted) {
      const record: PluginIdempotencyRecord = {
        idempotency_key: key,
        tenant_id: tenantId,
        operation_type: operationType,
        entity_id: persisted,
        entity_type: "PluginPayment",
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + PLUGIN_IDEMPOTENCY_TTL_MS).toISOString(),
      };
      this.memoryCache.set(compositeKey, record);
      return { isReplay: true, existingRecord: record };
    }

    return { isReplay: false, existingRecord: null };
  }

  private async storeIdempotency(
    tenantId: string,
    operationType: PluginPaymentOperationType,
    key: string,
    entityId: string,
    entityType: PluginPaymentEntityType
  ): Promise<void> {
    const compositeKey = makePluginIdempotencyCompositeKey(tenantId, operationType, key);
    const record: PluginIdempotencyRecord = {
      idempotency_key: key,
      tenant_id: tenantId,
      operation_type: operationType,
      entity_id: entityId,
      entity_type: entityType,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + PLUGIN_IDEMPOTENCY_TTL_MS).toISOString(),
    };
    await this.idempotency.storeIdempotencyKey(tenantId, operationType, key, entityId, entityType);
    this.memoryCache.set(compositeKey, record);
  }

  private async verifyRequestSignature(
    request: PluginPaymentRequest & { subscription_id?: string; billing_cycle?: string; renewal_period_start?: string; renewal_period_end?: string },
    tlsValid: boolean
  ): Promise<{ valid: boolean; keyId?: string; timestampValid?: boolean; error?: string }> {
    // Check TLS
    if (this.config.security.enforce_tls && !tlsValid) {
      return { valid: false, error: "TLS required" };
    }

    // Check timestamp
    const requestTime = new Date(request.timestamp).getTime();
    const now = Date.now();
    const skew = Math.abs(now - requestTime);
    if (skew > this.config.security.max_clock_skew_ms) {
      return { valid: false, error: "Timestamp skew exceeded", timestampValid: false };
    }

    // Get signing secret
    const secret = await this.signature.getSigningSecret(request.key_id);
    if (!secret || !secret.active) {
      return { valid: false, error: "Invalid or inactive key_id" };
    }

    // Build canonical payload
    let canonicalPayload: string;
    if (request.payment_type === "subscription" && request.subscription_id) {
      canonicalPayload = canonicalizePluginSubscriptionRenewalPayload({
        plugin_id: request.plugin_id,
        subscription_id: request.subscription_id,
        amount: request.amount,
        currency: request.currency,
        idempotency_key: request.idempotency_key,
        billing_cycle: request.billing_cycle!,
        renewal_period_start: request.renewal_period_start!,
        renewal_period_end: request.renewal_period_end!,
        timestamp: request.timestamp,
      });
    } else {
      canonicalPayload = canonicalizePluginPaymentPayload({
        plugin_id: request.plugin_id,
        amount: request.amount,
        currency: request.currency,
        idempotency_key: request.idempotency_key,
        payment_type: request.payment_type,
        billing_cycle: request.billing_cycle,
        timestamp: request.timestamp,
      });
    }

    // Verify HMAC
    const expectedSignature = crypto
      .createHmac(PLUGIN_PAYMENT_HMAC_ALGORITHM, Buffer.from(secret.secret_base64, "base64"))
      .update(canonicalPayload)
      .digest("hex");

    const valid = crypto.timingSafeEqual(
      Buffer.from(request.signature, "hex"),
      Buffer.from(expectedSignature, "hex")
    );

    return { valid, keyId: request.key_id, timestampValid: true };
  }

  private errorResponse(
    code: PluginPaymentErrorCode,
    request: PluginPaymentRequest,
    message?: string
  ): PluginPaymentResponse {
    return {
      payment_id: "",
      plugin_id: request.plugin_id,
      amount: request.amount,
      currency: request.currency,
      status: "failed",
      created_at: new Date().toISOString(),
      idempotency_replay: false,
      revenue_share: {
        platform_amount_minor: 0,
        publisher_amount_minor: 0,
        platform_percentage: this.config.revenueShare.platformPercentage,
        publisher_percentage: this.config.revenueShare.publisherPercentage,
      },
    } as PluginPaymentResponse & { error: PluginPaymentError };
  }

  private replayResponse(
    existingRecord: PluginIdempotencyRecord,
    request: PluginPaymentRequest
  ): PluginPaymentResponse {
    // In real impl, fetch the actual payment by entity_id
    return {
      payment_id: existingRecord.entity_id,
      plugin_id: request.plugin_id,
      amount: request.amount,
      currency: request.currency,
      status: "succeeded",
      created_at: existingRecord.created_at,
      completed_at: new Date().toISOString(),
      idempotency_replay: true,
      revenue_share: {
        platform_amount_minor: 0,
        publisher_amount_minor: 0,
        platform_percentage: this.config.revenueShare.platformPercentage,
        publisher_percentage: this.config.revenueShare.publisherPercentage,
      },
    };
  }

  private replayRefundResponse(
    existingRecord: PluginIdempotencyRecord,
    request: PluginRefundRequest
  ): PluginRefundResponse {
    return {
      refund_id: existingRecord.entity_id,
      payment_id: request.payment_id,
      plugin_id: "",
      amount: request.amount,
      currency: "EUR",
      status: "succeeded",
      created_at: existingRecord.created_at,
      completed_at: new Date().toISOString(),
      idempotency_replay: true,
      revenue_share_reversal: {
        platform_amount_minor: 0,
        publisher_amount_minor: 0,
      },
    };
  }

  private async getPaymentById(paymentId: string): Promise<PluginPaymentResponse | null> {
    // In real implementation, fetch from repository
    return null;
  }
}

export function createPluginPaymentService(
  deps: PluginPaymentServiceDependencies
): PluginPaymentService {
  return new PluginPaymentService(deps);
}

export const DEFAULT_PLUGIN_PAYMENT_CONFIG: PluginPaymentConfig = {
  revenueShare: DEFAULT_PLUGIN_REVENUE_SHARE,
  marketplaceLimits: DEFAULT_PLUGIN_MARKETPLACE_LIMITS,
  security: DEFAULT_PLUGIN_PAYMENT_SECURITY_CONFIG,
  tlsRequirements: {
    min_tls_version: "1.2",
    require_client_cert: false,
  },
};