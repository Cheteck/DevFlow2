/**
 * Shifty BAC — Retry Failed Refund
 * POST /api/shifty/refunds/:id/retry
 */

export async function retryRefund(req: any, res: any, parsedUrl: any, context: any) {
  const refundId = parsedUrl.pathname.split("/").slice(-2)[0]; // Extract :id from /refunds/:id/retry
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input = body ? JSON.parse(body) : {};
  const idempotencyKey = context.idempotencyKey || input.idempotencyKey;
  
  const refunds = context.container?.get("shifty.refunds");
  const refund = await refunds?.get(refundId);
  
  if (!refund || refund.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Refund not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (refund.status !== "failed") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: `Cannot retry refund in status ${refund.status}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const retryKey = `${idempotencyKey}:retry`;
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  // Simulate retry
  refund.status = "processing";
  refund.updatedAt = new Date().toISOString();
  
  if (refunds) await refunds.save(refund);
  if (idempotencyStore) await idempotencyStore.set(retryKey, { processedAt: new Date(), result: refund });
  
  // In real implementation, this would call the provider to retry the refund
  // For now, simulate success
  refund.status = "succeeded";
  refund.providerRefundId = `${refund.provider}_ref_${Date.now()}`;
  refund.processedAt = new Date().toISOString();
  refund.updatedAt = new Date().toISOString();
  
  if (refunds) await refunds.save(refund);
  
  // Record financial entry (double-entry bookkeeping)
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    // Platform debit
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "payment_refunded",
      amountInCents: -refund.amountInCents,
      currency: refund.currency,
      walletId: `wal-tenant:${refund.tenantId}`,
      walletOwnerType: "tenant",
      walletOwnerId: refund.tenantId,
      referenceId: refund.id,
      referenceType: "refund",
      tenantId: refund.tenantId,
      spaceId: refund.spaceId,
      description: `Refund processed for payment ${refund.paymentIntentId}`,
      createdAt: new Date().toISOString(),
    });
    // Buyer credit
    const paymentIntents = context.container?.get("shifty.paymentIntents");
    const paymentIntent = await paymentIntents?.get(refund.paymentIntentId);
    if (paymentIntent) {
      await financialEntries.append({
        id: `fe_${crypto.randomUUID()}`,
        type: "payment_refunded",
        amountInCents: refund.amountInCents,
        currency: refund.currency,
        walletId: `wal-user:${paymentIntent.userId}`,
        walletOwnerType: "user",
        walletOwnerId: paymentIntent.userId,
        referenceId: refund.id,
        referenceType: "refund",
        tenantId: refund.tenantId,
        spaceId: refund.spaceId,
        description: `Refund received for payment ${refund.paymentIntentId}`,
        createdAt: new Date().toISOString(),
      });
      
      // Update payment intent refund amount
      paymentIntent.amountRefundedInCents += refund.amountInCents;
      if (paymentIntent.amountRefundedInCents >= paymentIntent.amountReceivedInCents) {
        paymentIntent.status = "refunded";
      } else {
        paymentIntent.status = "partially_refunded";
      }
      paymentIntent.updatedAt = new Date().toISOString();
      if (paymentIntents) await paymentIntents.save(paymentIntent);
    }
  }
  
  // Publish events
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.refund.succeeded", {
      refundId: refund.id,
      paymentIntentId: refund.paymentIntentId,
      providerRefundId: refund.providerRefundId,
      amountRefundedInCents: refund.amountInCents,
      processedAt: refund.processedAt,
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: refund, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}