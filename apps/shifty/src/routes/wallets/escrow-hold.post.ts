/**
 * Shifty BAC — Escrow Hold
 * POST /api/shifty/wallets/:ownerType/:ownerId/escrow-hold
 */

export async function escrowHold(req: any, res: any, parsedUrl: any, context: any) {
  const pathParts = parsedUrl.pathname.split("/");
  const ownerType = pathParts[pathParts.length - 3];
  const ownerId = pathParts[pathParts.length - 2];
  
  if (ownerType !== "space") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Escrow holds only supported for space wallets", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input;
  try {
    input = body ? JSON.parse(body) : {};
  } catch {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Invalid JSON body", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (!input.amountInCents || !input.referenceType || !input.referenceId) {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Missing required fields: amountInCents, referenceType, referenceId", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyKey = context.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const wallets = context.container?.get("shifty.wallets");
  const escrowHolds = context.container?.get("shifty.escrowHolds");
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  const walletId = `wal-${ownerType}:${ownerId}`;
  let wallet = await wallets?.get(walletId);
  
  if (!wallet) {
    wallet = {
      id: walletId,
      ownerId,
      ownerType,
      balanceInCents: 0,
      currency: "EUR",
      isEscrowEnabled: true,
      escrowBalanceInCents: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
  
  if (wallet.tenantId && wallet.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Wallet not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (!wallet.isEscrowEnabled) {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Escrow not enabled for this wallet", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (wallet.balanceInCents < input.amountInCents) {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INSUFFICIENT_FUNDS", message: "Insufficient balance for escrow hold", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const holdId = `esc_${crypto.randomUUID()}`;
  const hold = {
    id: holdId,
    walletId,
    amountInCents: input.amountInCents,
    currency: wallet.currency,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    status: "held",
    createdAt: new Date().toISOString(),
    releasedAt: null,
    releasedAmountInCents: 0,
    tenantId: context.tenantId,
    spaceId: context.spaceId,
  };
  
  // Update wallet: move funds from available to escrow
  wallet.balanceInCents -= input.amountInCents;
  wallet.escrowBalanceInCents = (wallet.escrowBalanceInCents || 0) + input.amountInCents;
  wallet.updatedAt = new Date().toISOString();
  
  if (wallets) await wallets.save(wallet);
  if (escrowHolds) await escrowHolds.save(hold);
  if (idempotencyStore) await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: { hold, wallet } });
  
  // Record financial entry
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "escrow_held",
      amountInCents: -input.amountInCents,
      currency: wallet.currency,
      walletId,
      walletOwnerType: ownerType,
      walletOwnerId: ownerId,
      referenceId: holdId,
      referenceType: "escrow_hold",
      tenantId: context.tenantId,
      spaceId: context.spaceId,
      description: `Escrow hold for ${input.referenceType} ${input.referenceId}`,
      createdAt: new Date().toISOString(),
    });
  }
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.escrow.held", {
      holdId,
      walletId,
      amountInCents: input.amountInCents,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: { hold, wallet }, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}