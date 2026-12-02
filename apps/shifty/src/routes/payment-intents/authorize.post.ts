/**
 * Shifty BAC — Authorize Payment Intent
 * POST /api/shifty/payment-intents/:id/authorize
 */

export async function authorizePaymentIntent(req: any, res: any, parsedUrl: any, context: any) {
  const paymentIntentId = parsedUrl.pathname.split("/").pop();
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input = body ? JSON.parse(body) : {};
  const idempotencyKey = context.idempotencyKey || input.idempotencyKey;
  
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  const paymentIntent = await paymentIntents?.get(paymentIntentId);
  
  if (!paymentIntent || paymentIntent.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Payment intent not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (paymentIntent.status !== "requires_confirmation") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: `Cannot authorize payment intent in status ${paymentIntent.status}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const authKey = `${idempotencyKey}:authorize`;
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  // Simulate provider authorization
  const providerPaymentId = `${paymentIntent.provider}_pi_${paymentIntentId.slice(0,8)}_${Date.now()}`;
  
  paymentIntent.status = "processing";
  paymentIntent.providerPaymentId = providerPaymentId;
  paymentIntent.updatedAt = new Date().toISOString();
  
  if (paymentIntents) await paymentIntents.save(paymentIntent);
  if (idempotencyStore) await idempotencyStore.set(authKey, { processedAt: new Date(), result: paymentIntent });
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.payment_intent.authorized", {
      paymentIntentId: paymentIntent.id,
      providerPaymentId,
      amountInCents: paymentIntent.amountInCents,
      clientActionRequired: false,
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({
      data: {
        paymentIntent,
        clientAction: { type: "none" },
      },
      meta: { requestId: context.requestId, timestamp: new Date().toISOString() },
    }),
  };
}