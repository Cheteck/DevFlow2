/**
 * Shifty BAC — Create Payment Intent
 * POST /api/shifty/payment-intents
 */

import type { MiddlewareRegistration } from "@mosaix/contracts/bac";

export async function createPaymentIntent(req: any, res: any, parsedUrl: any, context: any) {
  // Read request body
  let body = "";
  for await (const chunk of req) {
    body += chunk;
  }
  
  let input;
  try {
    input = body ? JSON.parse(body) : {};
  } catch {
    return {
      status: 400,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid JSON body",
          requestId: context.requestId,
          timestamp: new Date().toISOString(),
        },
      }),
    };
  }
  
  // Validate required fields
  const requiredFields = ["referenceId", "referenceType", "amountInCents", "currency", "provider", "returnUrl", "customerEmail"];
  for (const field of requiredFields) {
    if (!input[field]) {
      return {
        status: 400,
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: `Missing required field: ${field}`,
            requestId: context.requestId,
            timestamp: new Date().toISOString(),
          },
        }),
      };
    }
  }
  
  // Check idempotency
  const idempotencyKey = context.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return {
      status: 200,
      headers: { 
        "Content-Type": "application/json; charset=utf-8",
        "Idempotency-Key": idempotencyKey,
        "X-Idempotency-Replay": "true",
      },
      body: JSON.stringify(context.cachedResponse),
    };
  }
  
  // Generate payment intent
  const paymentIntent = {
    id: `pi_${crypto.randomUUID()}`,
    referenceId: input.referenceId,
    referenceType: input.referenceType,
    amountInCents: input.amountInCents,
    currency: input.currency,
    status: "requires_payment_method",
    provider: input.provider,
    providerPaymentId: null,
    providerData: null,
    idempotencyKey,
    amountReceivedInCents: 0,
    amountRefundedInCents: 0,
    metadata: input.metadata || {},
    tenantId: context.tenantId,
    spaceId: context.spaceId,
    userId: context.auth?.userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    capturedAt: null,
    canceledAt: null,
  };
  
  // Store payment intent
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  if (paymentIntents) {
    await paymentIntents.save(paymentIntent);
  }
  
  // Store idempotency key
  if (idempotencyStore) {
    await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: paymentIntent });
  }
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.payment_intent.created", {
      paymentIntentId: paymentIntent.id,
      referenceId: paymentIntent.referenceId,
      referenceType: paymentIntent.referenceType,
      amountInCents: paymentIntent.amountInCents,
      currency: paymentIntent.currency,
      provider: paymentIntent.provider,
      tenantId: paymentIntent.tenantId,
      spaceId: paymentIntent.spaceId,
      userId: paymentIntent.userId,
    });
  }
  
  // Record financial entry
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "payment_received",
      amountInCents: paymentIntent.amountInCents,
      currency: paymentIntent.currency,
      walletId: `wal-user:${paymentIntent.userId}`,
      walletOwnerType: "user",
      walletOwnerId: paymentIntent.userId,
      referenceId: paymentIntent.id,
      referenceType: "payment_intent",
      tenantId: paymentIntent.tenantId,
      spaceId: paymentIntent.spaceId,
      description: `Payment intent created for ${paymentIntent.referenceType} ${paymentIntent.referenceId}`,
      createdAt: new Date().toISOString(),
    });
  }
  
  context.logger?.info("[shifty] Payment intent created", { paymentIntentId: paymentIntent.id, amount: paymentIntent.amountInCents });
  
  return {
    status: 201,
    headers: { 
      "Content-Type": "application/json; charset=utf-8",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      data: paymentIntent,
      meta: { requestId: context.requestId, timestamp: new Date().toISOString() },
    }),
  };
}