/**
 * Shifty BAC — Cancel Payment Intent
 * POST /api/shifty/payment-intents/:id/cancel
 */

export async function cancelPaymentIntent(req: any, res: any, parsedUrl: any, context: any) {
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
  
  const cancellableStatuses = ["requires_payment_method", "requires_confirmation", "processing", "authorized"];
  if (!cancellableStatuses.includes(paymentIntent.status)) {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: `Cannot cancel payment intent in status ${paymentIntent.status}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const cancelKey = `${idempotencyKey}:cancel`;
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  // If authorized, simulate provider void
  if (paymentIntent.status === "authorized" && paymentIntent.providerPaymentId) {
    // In real implementation: await provider.void({ paymentIntentId, providerRef: paymentIntent.providerPaymentId })
  }
  
  paymentIntent.status = "canceled";
  paymentIntent.canceledAt = new Date().toISOString();
  paymentIntent.updatedAt = new Date().toISOString();
  
  if (paymentIntents) await paymentIntents.save(paymentIntent);
  if (idempotencyStore) await idempotencyStore.set(cancelKey, { processedAt: new Date(), result: paymentIntent });
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.payment_intent.canceled", {
      paymentIntentId: paymentIntent.id,
      providerPaymentId: paymentIntent.providerPaymentId,
      canceledAt: paymentIntent.canceledAt,
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: paymentIntent, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}