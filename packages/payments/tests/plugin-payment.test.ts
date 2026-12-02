/**
 * @mosaix/payments/tests — Plugin Payment and Idempotency Tests
 */

import { describe, it, expect, vi } from "vitest";
import { PluginPaymentService } from "../src/plugin/plugin-payment-service.js";
import {
  PluginRevenueShareConfig,
  PluginMarketplaceLimits,
  PluginPaymentSecurityConfig,
  PluginPaymentSigningSecret,
  DEFAULT_PLUGIN_REVENUE_SHARE,
  DEFAULT_PLUGIN_MARKETPLACE_LIMITS,
  DEFAULT_PLUGIN_PAYMENT_SECURITY_CONFIG,
  PLUGIN_PAYMENT_HMAC_ALGORITHM,
  PLUGIN_PAYMENT_MAX_CLOCK_SKEW_MS,
  canonicalizePluginPaymentPayload,
} from "@mosaix/contracts";
import type {
  PluginPaymentRequest,
  PluginPaymentProviderPort,
  PluginPaymentValidationPort,
  PluginPaymentIdempotencyPort,
  PluginPaymentSignaturePort,
  PluginPaymentEvent,
} from "@mosaix/contracts";
import * as crypto from "crypto";

describe("PluginPaymentService", () => {
  const mockSecret = "test-secret-base64-key-32-bytes-long==";
  const mockKeyId = "key_v1";

  const mockProvider: PluginPaymentProviderPort = {
    createPaymentIntent: async () => ({
      success: true,
      providerRef: "prov_pi_123",
      clientSecret: "pi_123_secret",
    }),
    capturePayment: async () => ({ success: true }),
    voidPayment: async () => ({ success: true }),
    refundPayment: async () => ({ success: true, refundedAmountMinor: 1000 }),
    createSubscriptionIntent: async () => ({
      success: true,
      providerRef: "prov_sub_123",
    }),
    createPayout: async () => ({ success: true, providerPayoutId: "po_123" }),
    verifyWebhook: () => true,
  };

  const storedKeys = new Map<string, string>();
  const mockIdempotency: PluginPaymentIdempotencyPort = {
    checkIdempotencyKey: async (_tenant, _op, key) => storedKeys.get(key) || null,
    storeIdempotencyKey: async (_tenant, _op, key, entityId) => {
      storedKeys.set(key, entityId);
    },
    getPluginIdempotencyKeys: async () => Array.from(storedKeys.values()),
  };

  const mockSignature: PluginPaymentSignaturePort = {
    verifySignature: async () => ({ valid: true, keyId: mockKeyId }),
    getSigningSecret: async (keyId) =>
      keyId === mockKeyId
        ? {
            key_id: mockKeyId,
            secret_base64: Buffer.from(mockSecret).toString("base64"),
            active: true,
            created_at: new Date().toISOString(),
          }
        : null,
  };

  const mockValidation: PluginPaymentValidationPort = {
    validatePlugin: async () => ({
      valid: true,
      plugin: {
        id: "plugin_uuid_123",
        name: "Test AI Plugin",
        publisherId: "pub_uuid_456",
        publisherVerified: true,
        priceMinor: 10000, // 100.00 EUR
        currency: "EUR",
        isSubscription: false,
        tags: ["ai"],
      },
    }),
    validatePublisher: async () => ({
      valid: true,
      publisher: {
        id: "pub_uuid_456",
        name: "Test Publisher",
        verified: true,
        payoutDetailsConfigured: true,
      },
    }),
    checkUsageLimits: async () => ({
      allowed: true,
      currentUsageMinor: 0,
      limitMinor: 1000000,
      remainingMinor: 990000,
    }),
    computeRevenueShare: ({ amountMinor, config }) => {
      const platformPct = config?.platformPercentage ?? 30;
      const publisherPct = config?.publisherPercentage ?? 70;
      const platformAmountMinor = Math.round((amountMinor * platformPct) / 100);
      const publisherAmountMinor = amountMinor - platformAmountMinor;
      return {
        platformAmountMinor,
        publisherAmountMinor,
        platformPercentage: platformPct,
        publisherPercentage: publisherPct,
      };
    },
    recordPayment: async () => {},
    recordRefund: async () => {},
    createPayoutRecord: async () => ({ payoutId: "po_record_123" }),
  };

  const events: PluginPaymentEvent[] = [];
  const emitEvent = async (event: PluginPaymentEvent) => {
    events.push(event);
  };

  const testConfig = {
    revenueShare: DEFAULT_PLUGIN_REVENUE_SHARE,
    marketplaceLimits: DEFAULT_PLUGIN_MARKETPLACE_LIMITS,
    security: DEFAULT_PLUGIN_PAYMENT_SECURITY_CONFIG,
    tlsRequirements: {
      min_tls_version: "1.2" as const,
      require_client_cert: false,
    },
  };

  const service = new PluginPaymentService({
    provider: mockProvider,
    validation: mockValidation,
    idempotency: mockIdempotency,
    signature: mockSignature,
    eventEmitter: emitEvent,
    config: testConfig,
  });

  it("successfully processes plugin purchase with revenue share and signature verification", async () => {
    storedKeys.clear();
    events.length = 0;

    const timestamp = new Date().toISOString();
    const idempotencyKey = "01948841-2834-7000-8000-000000000001";
    const payload = {
      plugin_id: "plugin_uuid_123",
      amount: 10000,
      currency: "EUR" as const,
      idempotency_key: idempotencyKey,
      payment_type: "purchase" as const,
      timestamp,
    };

    const canonical = JSON.stringify({
      amount: payload.amount,
      currency: payload.currency,
      idempotency_key: payload.idempotency_key,
      payment_type: payload.payment_type,
      plugin_id: payload.plugin_id,
      timestamp: payload.timestamp,
    });

    const signature = crypto
      .createHmac("SHA-256", Buffer.from(mockSecret))
      .update(canonical)
      .digest("hex");

    const request: PluginPaymentRequest = {
      ...payload,
      signature,
      key_id: mockKeyId,
    };

    const result = await service.processPurchase(request, {
      tenantId: "org_acme:space_default",
      customerId: "cust_789",
      customerEmail: "user@acme.com",
      customerName: "Acme User",
      returnUrl: "https://app.mosaix.com/return",
      tlsValid: true,
    });

    expect(result.status).toBe("processing");
    expect(result.amount).toBe(10000);
    expect(result.revenue_share.platform_amount_minor).toBe(3000); // 30%
    expect(result.revenue_share.publisher_amount_minor).toBe(7000); // 70%
    expect(events.length).toBe(1);
    expect(events[0]?.type).toBe("plugin.payment.intent.created");
  });

  it("enforces idempotency on repeated purchase requests", async () => {
    const idempotencyKey = "01948841-2834-7000-8000-000000000002";
    const timestamp = new Date().toISOString();
    const payload = {
      plugin_id: "plugin_uuid_123",
      amount: 10000,
      currency: "EUR" as const,
      idempotency_key: idempotencyKey,
      payment_type: "purchase" as const,
      timestamp,
    };

    const canonical = JSON.stringify({
      amount: payload.amount,
      currency: payload.currency,
      idempotency_key: payload.idempotency_key,
      payment_type: payload.payment_type,
      plugin_id: payload.plugin_id,
      timestamp: payload.timestamp,
    });

    const signature = crypto
      .createHmac("SHA-256", Buffer.from(mockSecret))
      .update(canonical)
      .digest("hex");

    const request: PluginPaymentRequest = {
      ...payload,
      signature,
      key_id: mockKeyId,
    };

    // First call
    const r1 = await service.processPurchase(request, {
      tenantId: "org_acme:space_default",
      customerId: "cust_789",
      customerEmail: "user@acme.com",
      customerName: "Acme User",
      returnUrl: "https://app.mosaix.com/return",
      tlsValid: true,
    });

    expect(r1.idempotency_replay).toBe(false);

    // Second call with same idempotency key
    const r2 = await service.processPurchase(request, {
      tenantId: "org_acme:space_default",
      customerId: "cust_789",
      customerEmail: "user@acme.com",
      customerName: "Acme User",
      returnUrl: "https://app.mosaix.com/return",
      tlsValid: true,
    });

    expect(r2.idempotency_replay).toBe(true);
    expect(r2.payment_id).toBe(r1.payment_id);
  });
});