/**
 * Shifty BAC — Capture Payment Intent
 * POST /api/shifty/payment-intents/:id/capture
 */

export async function capturePaymentIntent(req: any, res: any, parsedUrl: any, context: any) {
  const paymentIntentId = parsedUrl.pathname.split("/").pop();
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input = body ? JSON.parse(body) : {};
  const idempotencyKey = context.idempotencyKey || input.idempotencyKey;
  const amountInCents = input.amountInCents || 0;
  
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  const paymentIntent = await paymentIntents?.get(paymentIntentId);
  
  if (!paymentIntent || paymentIntent.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Payment intent not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (paymentIntent.status !== "processing" && paymentIntent.status !== "authorized") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: `Cannot capture payment intent in status ${paymentIntent.status}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const captureKey = `${idempotencyKey}:capture`;
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  // Simulate provider capture
  const providerCaptureId = `${paymentIntent.provider}_cap_${Date.now()}`;
  const capturedAmount = amountInCents > 0 ? amountInCents : paymentIntent.amountInCents;
  
  paymentIntent.status = "succeeded";
  paymentIntent.amountReceivedInCents = capturedAmount;
  paymentIntent.providerData = { ...paymentIntent.providerData, providerCaptureId };
  paymentIntent.capturedAt = new Date().toISOString();
  paymentIntent.updatedAt = new Date().toISOString();
  
  if (paymentIntents) await paymentIntents.save(paymentIntent);
  if (idempotencyStore) await idempotencyStore.set(captureKey, { processedAt: new Date(), result: paymentIntent });
  
  // Calculate commission
  const commissionRate = (context.container?.get("shifty.config")?.defaultCommissionRateBps || 500) / 10000;
  const commissionAmount = Math.round(capturedAmount * commissionRate);
  const netAmount = capturedAmount - commissionAmount;
  
  // Record financial entry (double-entry bookkeeping)
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    // Buyer debit
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "payment_received",
      amountInCents: -capturedAmount,
      currency: paymentIntent.currency,
      walletId: `wal-user:${paymentIntent.userId}`,
      walletOwnerType: "user",
      walletOwnerId: paymentIntent.userId,
      referenceId: paymentIntent.id,
      referenceType: "payment_intent",
      tenantId: paymentIntent.tenantId,
      spaceId: paymentIntent.spaceId,
      description: `Payment captured for ${paymentIntent.referenceType} ${paymentIntent.referenceId}`,
      createdAt: new Date().toISOString(),
    });
    // Platform credit (net amount)
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "payment_received",
      amountInCents: netAmount,
      currency: paymentIntent.currency,
      walletId: `wal-tenant:${paymentIntent.tenantId}`,
      walletOwnerType: "tenant",
      walletOwnerId: paymentIntent.tenantId,
      referenceId: paymentIntent.id,
      referenceType: "payment_intent",
      tenantId: paymentIntent.tenantId,
      spaceId: paymentIntent.spaceId,
      description: `Net amount received for ${paymentIntent.referenceType} ${paymentIntent.referenceId}`,
      createdAt: new Date().toISOString(),
    });
    
    // Commission entry
    if (commissionAmount > 0) {
      await financialEntries.append({
        id: `fe_${crypto.randomUUID()}`,
        type: "platform_commission",
        amountInCents: commissionAmount,
        currency: paymentIntent.currency,
        walletId: `wal-tenant:${paymentIntent.tenantId}_commission`,
        walletOwnerType: "tenant",
        walletOwnerId: paymentIntent.tenantId,
        referenceId: paymentIntent.id,
        referenceType: "payment_intent",
        tenantId: paymentIntent.tenantId,
        spaceId: paymentIntent.spaceId,
        description: `Platform commission for ${paymentIntent.referenceType} ${paymentIntent.referenceId}`,
        createdAt: new Date().toISOString(),
      });
    }
  }
  
  // Publish events
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.payment_intent.captured", {
      paymentIntentId: paymentIntent.id,
      providerPaymentId: paymentIntent.providerPaymentId,
      amountReceivedInCents: capturedAmount,
      providerFeeInCents: commissionAmount || 0,
      capturedAt: paymentIntent.capturedAt,
    });
    eventBus.publish("shifty.ledger.entry_recorded", {
      entryId: `fe_${crypto.randomUUID()}`,
      type: "payment_received",
      amountInCents: capturedAmount,
      walletId: `wal-tenant:${paymentIntent.tenantId}`,
      walletOwnerType: "tenant",
      walletOwnerId: paymentIntent.tenantId,
      referenceId: paymentIntent.id,
      referenceType: "payment_intent",
      tenantId: paymentIntent.tenantId,
      spaceId: paymentIntent.spaceId,
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: paymentIntent, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}