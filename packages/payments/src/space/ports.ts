/**
 * @mosaix/payments — Space Payment Ports
 *
 * Port interfaces and in-memory implementations for Space payments.
 * Following the same pattern as booking payments for consistency.
 */

import type {
  SpacePaymentRequest,
  SpacePaymentResponse,
  SpacePaymentRules,
  SpacePaymentSignaturePayload,
  SpacePaymentError,
  SpacePaymentErrorCode,
} from "@mosaix/contracts";

/**
 * Space Payment Provider Port
 * Implementations handle the technical execution with payment providers (Stripe, SATIM, etc.)
 */
export interface SpacePaymentProviderPort {
  /** Create a payment intent with the provider. */
  createPayment(input: {
    paymentId: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
    spaceId: string;
    metadata?: Record<string, unknown>;
  }): Promise<{
    success: boolean;
    providerRef: string;
    redirectUrl?: string;
    errorCode?: string;
    errorMessage?: string;
  }>;

  /** Capture a previously authorized payment. */
  capturePayment(input: {
    paymentId: string;
    providerRef: string;
    amount: number;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    errorCode?: string;
    errorMessage?: string;
  }>;

  /** Void/cancel an authorized but not captured payment. */
  voidPayment(input: {
    paymentId: string;
    providerRef: string;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    errorCode?: string;
    errorMessage?: string;
  }>;

  /** Refund a captured payment. */
  refundPayment(input: {
    paymentId: string;
    providerRef: string;
    amount: number;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    refundedAmount: number;
    errorCode?: string;
    errorMessage?: string;
  }>;

  /** Verify webhook signature from provider. */
  verifyWebhook(signature: string, payload: unknown): boolean;
}

/**
 * Space Payment Idempotency Port
 * Handles idempotency key storage and validation.
 */
export interface SpacePaymentIdempotencyPort {
  /** Check if an idempotency key has been seen before for a given operation type.
   * Returns the existing payment ID if found, null otherwise. */
  checkIdempotencyKey(spaceId: string, operationType: string, key: string): Promise<string | null>;

  /** Store a new idempotency key mapping to a payment ID. */
  storeIdempotencyKey(spaceId: string, operationType: string, key: string, paymentId: string): Promise<void>;
}

/**
 * Space Payment Signature Port
 * Handles HMAC signature verification for Space payment requests.
 */
export interface SpacePaymentSignaturePort {
  /** Verify a signature over the canonical payload.
   * Returns the keyId if valid, throws if invalid. */
  verifySignature(input: {
    payload: SpacePaymentSignaturePayload;
    signature: string;
    algorithm: "HMAC-SHA256";
    keyId: string;
  }): Promise<{ valid: boolean; keyId: string }>;

  /** Get the signing secret for a keyId (for HMAC verification). */
  getSigningSecret(keyId: string): Promise<{ secret: string; algorithm: string } | null>;
}

/**
 * Space Payment Rules Port
 * Provides Space-specific business rules (usage caps, free-tier, etc.)
 */
export interface SpacePaymentRulesPort {
  /** Get payment rules for a Space. */
  getRules(spaceId: string): Promise<SpacePaymentRules | null>;

  /** Check if a payment amount is within limits for a Space. */
  validateAmount(spaceId: string, amount: number, currency: string): Promise<{
    valid: boolean;
    error?: string;
    errorCode?: SpacePaymentErrorCode;
  }>;

  /** Check free-tier eligibility for a Space. */
  checkFreeTier(spaceId: string, amount: number, currency: string): Promise<{
    eligible: boolean;
    exceedsCap: boolean;
    error?: string;
  }>;

  /** Check usage cap for a billing period. */
  checkUsageCap(spaceId: string, amount: number, currency: string): Promise<{
    withinLimit: boolean;
    exceedsPeriodLimit: boolean;
    error?: string;
  }>;
}

/**
 * In-memory idempotency store (test/development).
 */
export class InMemorySpaceIdempotencyPort implements SpacePaymentIdempotencyPort {
  private store = new Map<string, string>();

  private compositeKey(spaceId: string, operationType: string, key: string): string {
    return `${spaceId}:${operationType}:${key}`;
  }

  async checkIdempotencyKey(spaceId: string, operationType: string, key: string): Promise<string | null> {
    return this.store.get(this.compositeKey(spaceId, operationType, key)) ?? null;
  }

  async storeIdempotencyKey(
    spaceId: string,
    operationType: string,
    key: string,
    paymentId: string
  ): Promise<void> {
    this.store.set(this.compositeKey(spaceId, operationType, key), paymentId);
  }

  clear(): void {
    this.store.clear();
  }
}

/**
 * In-memory HMAC signature verification (test/development).
 * Accepts any non-empty signature for testing purposes.
 */
export class InMemorySpaceSignaturePort implements SpacePaymentSignaturePort {
  private secrets = new Map<string, { secret: string; algorithm: string }>();

  async verifySignature(input: {
    payload: SpacePaymentSignaturePayload;
    signature: string;
    algorithm: "HMAC-SHA256";
    keyId: string;
  }): Promise<{ valid: boolean; keyId: string }> {
    // Test mode: accept any non-empty signature
    return { valid: input.signature.length > 0, keyId: input.keyId };
  }

  async getSigningSecret(keyId: string): Promise<{ secret: string; algorithm: string } | null> {
    return this.secrets.get(keyId) ?? null;
  }

  registerSecret(keyId: string, secret: string, algorithm: string = "HMAC-SHA256"): void {
    this.secrets.set(keyId, { secret, algorithm });
  }
}

/**
 * In-memory payment provider (test/development).
 * Simulates a payment gateway without external calls.
 */
export class InMemorySpacePaymentProvider implements SpacePaymentProviderPort {
  private authorized = new Map<string, { providerRef: string; amount: number }>();
  private captured = new Set<string>();
  private voids = new Set<string>();
  private refunds = new Map<string, number>();

  async createPayment(input: {
    paymentId: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
    spaceId: string;
    metadata?: Record<string, unknown>;
  }): Promise<{
    success: boolean;
    providerRef: string;
    redirectUrl?: string;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const providerRef = `prov_${input.paymentId}_${Date.now()}`;
    this.authorized.set(input.paymentId, { providerRef, amount: input.amount });
    return {
      success: true,
      providerRef,
      redirectUrl: `https://pay.mosaix.dev/complete?payment_id=${providerRef}&status=authorized`,
    };
  }

  async capturePayment(input: {
    paymentId: string;
    providerRef: string;
    amount: number;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const auth = this.authorized.get(input.paymentId);
    if (!auth || auth.providerRef !== input.providerRef) {
      return { success: false, errorCode: "INVALID_PROVIDER_REF", errorMessage: "Invalid provider reference" };
    }
    if (!this.captured.has(input.paymentId)) {
      this.captured.add(input.paymentId);
    }
    return { success: true };
  }

  async voidPayment(input: {
    paymentId: string;
    providerRef: string;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const auth = this.authorized.get(input.paymentId);
    if (!auth || auth.providerRef !== input.providerRef) {
      return { success: false, errorCode: "INVALID_PROVIDER_REF", errorMessage: "Invalid provider reference" };
    }
    this.voids.add(input.paymentId);
    return { success: true };
  }

  async refundPayment(input: {
    paymentId: string;
    providerRef: string;
    amount: number;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    refundedAmount: number;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const auth = this.authorized.get(input.paymentId);
    if (!auth || auth.providerRef !== input.providerRef) {
      return { success: false, refundedAmount: 0, errorCode: "INVALID_PROVIDER_REF", errorMessage: "Invalid provider reference" };
    }
    if (!this.captured.has(input.paymentId)) {
      return { success: false, refundedAmount: 0, errorCode: "NOT_CAPTURED", errorMessage: "Payment not captured" };
    }
    const alreadyRefunded = this.refunds.get(input.paymentId) ?? 0;
    if (alreadyRefunded + input.amount > auth.amount) {
      return { success: false, refundedAmount: 0, errorCode: "EXCEEDS_CAPTURED", errorMessage: "Refund exceeds captured amount" };
    }
    this.refunds.set(input.paymentId, alreadyRefunded + input.amount);
    return { success: true, refundedAmount: input.amount };
  }

  verifyWebhook(signature: string, payload: unknown): boolean {
    // Test mode: accept any non-empty signature
    return signature.length > 0;
  }

  reset(): void {
    this.authorized.clear();
    this.captured.clear();
    this.voids.clear();
    this.refunds.clear();
  }
}

/**
 * In-memory Space rules port (test/development).
 * Returns default rules for all Spaces.
 */
export class InMemorySpaceRulesPort implements SpacePaymentRulesPort {
  private rulesMap = new Map<string, SpacePaymentRules>();

  async getRules(spaceId: string): Promise<SpacePaymentRules | null> {
    return this.rulesMap.get(spaceId) ?? null;
  }

  async validateAmount(spaceId: string, amount: number, currency: string): Promise<{
    valid: boolean;
    error?: string;
    errorCode?: SpacePaymentErrorCode;
  }> {
    const rules = await this.getRules(spaceId);
    if (!rules) {
      return { valid: true }; // Default: allow if no rules configured
    }

    if (amount < rules.min_amount) {
      return { valid: false, error: "INVALID_AMOUNT", errorCode: "INVALID_AMOUNT" };
    }
    if (amount > rules.max_amount_per_transaction) {
      return { valid: false, error: "INVALID_AMOUNT", errorCode: "INVALID_AMOUNT" };
    }
    if (!rules.supported_currencies.includes(currency)) {
      return { valid: false, error: "INVALID_CURRENCY", errorCode: "INVALID_CURRENCY" };
    }
    return { valid: true };
  }

  async checkFreeTier(spaceId: string, amount: number, currency: string): Promise<{
    eligible: boolean;
    exceedsCap: boolean;
    error?: string;
  }> {
    const rules = await this.getRules(spaceId);
    if (!rules) {
      return { eligible: false, exceedsCap: false };
    }

    if (!rules.free_tier_eligible) {
      return { eligible: false, exceedsCap: false };
    }

    if (rules.free_tier_cap && amount > rules.free_tier_cap) {
      return {
        eligible: true,
        exceedsCap: true,
        error: `Free tier cap exceeded. Maximum is ${rules.free_tier_cap / 100} ${currency}`,
      };
    }

    return { eligible: true, exceedsCap: false };
  }

  async checkUsageCap(spaceId: string, amount: number, currency: string): Promise<{
    withinLimit: boolean;
    exceedsPeriodLimit: boolean;
    error?: string;
  }> {
    const rules = await this.getRules(spaceId);
    if (!rules) {
      return { withinLimit: true, exceedsPeriodLimit: false };
    }

    if (amount > rules.max_amount_per_period) {
      return {
        withinLimit: false,
        exceedsPeriodLimit: true,
        error: `Payment exceeds maximum limit of ${rules.max_amount_per_period / 100} ${currency} per ${rules.billing_period}`,
      };
    }

    return { withinLimit: true, exceedsPeriodLimit: false };
  }

  setRules(spaceId: string, rules: SpacePaymentRules): void {
    this.rulesMap.set(spaceId, rules);
  }
}