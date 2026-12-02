/**
 * Shifty BAC — Recharge Wallet
 * POST /api/shifty/wallets/:ownerType/:ownerId/recharge
 */

export async function rechargeWallet(req: any, res: any, parsedUrl: any, context: any) {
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
  
  if (!input.amountInCents || !input.currency || !input.paymentIntentId) {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Missing required fields: amountInCents, currency, paymentIntentId", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyKey = context.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const wallets = context.container?.get("shifty.wallets");
  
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
      currency: input.currency,
      isEscrowEnabled: ownerType === "space",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
  
  // Check tenant isolation
  if (wallet.tenantId && wallet.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Wallet not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Update wallet balance
  wallet.balanceInCents += input.amountInCents;
  wallet.updatedAt = new Date().toISOString();
  
  if (wallets) await wallets.save(wallet);
  if (idempotencyStore) await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: wallet });
  
  // Record financial entry
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "wallet_recharge",
      amountInCents: input.amountInCents,
      currency: input.currency,
      walletId,
      walletOwnerType: ownerType,
      walletOwnerId: ownerId,
      referenceId: input.paymentIntentId,
      referenceType: "wallet",
      tenantId: context.tenantId,
      spaceId: context.spaceId,
      description: `Wallet recharge for ${ownerType} ${ownerId}`,
      createdAt: new Date().toISOString(),
    });
  }
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.wallet.balance_changed", {
      walletId,
      ownerId,
      ownerType,
      previousBalanceInCents: wallet.balanceInCents - input.amountInCents,
      newBalanceInCents: wallet.balanceInCents,
      currency: wallet.currency,
      transactionId: `fe_${crypto.randomUUID()}`,
      transactionType: "wallet_recharge",
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: wallet, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}