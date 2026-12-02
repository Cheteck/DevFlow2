/**
 * Shifty BAC — Create Refund
 * POST /api/shifty/refunds
 */

export async function createRefund(req: any, res: any, parsedUrl: any, context: any) {
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input;
  try {
    input = body ? JSON.parse(body) : {};
  } catch {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Invalid JSON body", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (!input.paymentIntentId || !input.amountInCents || !input.reason) {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Missing required fields: paymentIntentId, amountInCents, reason", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyKey = context.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const refunds = context.container?.get("shifty.refunds");
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  // Find parent payment intent
  const paymentIntent = await paymentIntents?.get(input.paymentIntentId);
  if (!paymentIntent || paymentIntent.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Payment intent not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (paymentIntent.status !== "succeeded" && paymentIntent.status !== "partially_refunded") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: `Cannot refund payment intent in status ${paymentIntent.status}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const maxRefundable = paymentIntent.amountReceivedInCents - paymentIntent.amountRefundedInCents;
  if (input.amountInCents > maxRefundable) {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "CONFLICT", message: `Refund amount exceeds max refundable: ${maxRefundable}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const refund = {
    id: `ref_${crypto.randomUUID()}`,
    paymentIntentId: input.paymentIntentId,
    amountInCents: input.amountInCents,
    currency: paymentIntent.currency,
    reason: input.reason,
    status: "pending",
    provider: paymentIntent.provider,
    providerRefundId: null,
    idempotencyKey,
    tenantId: context.tenantId,
    spaceId: context.spaceId,
    userId: context.auth?.userId,
    metadata: input.metadata || {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    processedAt: null,
    failedAt: null,
    failureReason: null,
  };
  
  if (refunds) await refunds.save(refund);
  if (idempotencyStore) await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: refund });
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.refund.created", {
      refundId: refund.id,
      paymentIntentId: refund.paymentIntentId,
      amountInCents: refund.amountInCents,
      currency: refund.currency,
      reason: refund.reason,
      tenantId: refund.tenantId,
      spaceId: refund.spaceId,
    });
  }
  
  return {
    status: 201,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: refund, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}