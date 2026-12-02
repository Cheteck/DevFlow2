/**
 * Shifty BAC — Payout (Wallet to Bank)
 * POST /api/shifty/wallets/:ownerType/:ownerId/payout
 */

export async function payout(req: any, res: any, parsedUrl: any, context: any) {
  const pathParts = parsedUrl.pathname.split("/");
  const ownerType = pathParts[pathParts.length - 3];
  const ownerId = pathParts[pathParts.length - 2];
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input;
  try {
    input = body ? JSON.parse(body) : {};
  } catch {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Invalid JSON body", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (!input.amountInCents || !input.currency || !input.destination) {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Missing required fields: amountInCents, currency, destination", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyKey = context.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const wallets = context.container?.get("shifty.wallets");
  const payouts = context.container?.get("shifty.payouts");
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  const walletId = `wal-${ownerType}:${ownerId}`;
  const wallet = await wallets?.get(walletId);
  
  if (!wallet || wallet.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Wallet not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (wallet.balanceInCents < input.amountInCents) {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INSUFFICIENT_FUNDS", message: "Insufficient balance for payout", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const payout = {
    id: `pay_${crypto.randomUUID()}`,
    walletId,
    amountInCents: input.amountInCents,
    currency: input.currency,
    destination: input.destination,
    status: "pending",
    provider: input.provider || "stripe",
    providerPayoutId: null,
    idempotencyKey,
    tenantId: context.tenantId,
    spaceId: context.spaceId,
    metadata: input.metadata || {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    processedAt: null,
    failedAt: null,
    failureReason: null,
  };
  
  // Update wallet
  wallet.balanceInCents -= input.amountInCents;
  wallet.updatedAt = new Date().toISOString();
  
  if (wallets) await wallets.save(wallet);
  if (payouts) await payouts.save(payout);
  if (idempotencyStore) await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: { payout, wallet } });
  
  // Record financial entry
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "payout_initiated",
      amountInCents: -input.amountInCents,
      currency: input.currency,
      walletId,
      walletOwnerType: ownerType,
      walletOwnerId: ownerId,
      referenceId: payout.id,
      referenceType: "payout",
      tenantId: context.tenantId,
      spaceId: context.spaceId,
      description: `Payout initiated to ${input.destination.type || input.destination}`,
      createdAt: new Date().toISOString(),
    });
  }
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.payout.created", {
      payoutId: payout.id,
      walletId,
      amountInCents: payout.amountInCents,
      currency: payout.currency,
      destination: payout.destination,
    });
  }
  
  return {
    status: 201,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: { payout, wallet }, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}