/**
 * Shifty BAC — Confirm Payment Intent
 * POST /api/shifty/payment-intents/:id/confirm
 */

export async function confirmPaymentIntent(req: any, res: any, parsedUrl: any, context: any) {
  const paymentIntentId = parsedUrl.pathname.split("/").pop(); // Extract :id from path
  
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
        error: { code: "VALIDATION_ERROR", message: "Invalid JSON body", requestId: context.requestId, timestamp: new Date().toISOString() },
      }),
    };
  }
  
  // Validate required fields
  if (!input.paymentMethodId) {
    return {
      status: 400,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Missing paymentMethodId", requestId: context.requestId, timestamp: new Date().toISOString() } }),
    };
  }
  
  // Get payment intent
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  const paymentIntent = await paymentIntents?.get(paymentIntentId);
  
  if (!paymentIntent) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Payment intent not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Check tenant isolation
  if (paymentIntent.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Payment intent not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Check status transition
  if (paymentIntent.status !== "requires_payment_method") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: `Cannot confirm payment intent in status ${paymentIntent.status}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Check idempotency
  const idempotencyKey = context.idempotencyKey || input.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const confirmKey = `${idempotencyKey}:confirm`;
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  // Update payment intent
  paymentIntent.status = "requires_confirmation";
  paymentIntent.providerData = { ...paymentIntent.providerData, paymentMethodId: input.paymentMethodId };
  paymentIntent.updatedAt = new Date().toISOString();
  
  if (paymentIntents) await paymentIntents.save(paymentIntent);
  if (idempotencyStore) await idempotencyStore.set(confirmKey, { processedAt: new Date(), result: paymentIntent });
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: paymentIntent, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}