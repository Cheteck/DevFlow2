/**
 * Shifty BAC — Escrow Release
 * POST /api/shifty/wallets/:ownerType/:ownerId/escrow-release
 */

export async function escrowRelease(req: any, res: any, parsedUrl: any, context: any) {
  const pathParts = parsedUrl.pathname.split("/");
  const ownerType = pathParts[pathParts.length - 3];
  const ownerId = pathParts[pathParts.length - 2];
  
  if (ownerType !== "space") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Escrow releases only supported for space wallets", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  let input;
  try {
    input = body ? JSON.parse(body) : {};
  } catch {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Invalid JSON body", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (!input.holdId || !input.amountInCents) {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Missing required fields: holdId, amountInCents", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const idempotencyKey = context.idempotencyKey;
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const wallets = context.container?.get("shifty.wallets");
  const escrowHolds = context.container?.get("shifty.escrowHolds");
  
  if (context.idempotencyReplay && context.cachedResponse) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey, "X-Idempotency-Replay": "true" }, body: JSON.stringify(context.cachedResponse) };
  }
  
  const walletId = `wal-${ownerType}:${ownerId}`;
  const wallet = await wallets?.get(walletId);
  const hold = await escrowHolds?.get(input.holdId);
  
  if (!wallet || wallet.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Wallet not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (!hold || hold.walletId !== walletId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Escrow hold not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  if (hold.status === "released") {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_STATE_TRANSITION", message: "Escrow hold already released", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  const availableToRelease = hold.amountInCents - hold.releasedAmountInCents;
  if (input.amountInCents > availableToRelease) {
    return { status: 422, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "CONFLICT", message: `Cannot release more than held amount: ${availableToRelease}`, requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Update hold
  hold.releasedAmountInCents += input.amountInCents;
  if (hold.releasedAmountInCents >= hold.amountInCents) {
    hold.status = "released";
  }
  hold.releasedAt = new Date().toISOString();
  
  // Update wallet: move funds from escrow to available
  wallet.escrowBalanceInCents = (wallet.escrowBalanceInCents || 0) - input.amountInCents;
  wallet.balanceInCents += input.amountInCents;
  wallet.updatedAt = new Date().toISOString();
  
  if (wallets) await wallets.save(wallet);
  if (escrowHolds) await escrowHolds.save(hold);
  if (idempotencyStore) await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: { hold, wallet } });
  
  // Record financial entry
  const financialEntries = context.container?.get("shifty.financialEntries");
  if (financialEntries) {
    await financialEntries.append({
      id: `fe_${crypto.randomUUID()}`,
      type: "escrow_released",
      amountInCents: input.amountInCents,
      currency: wallet.currency,
      walletId,
      walletOwnerType: ownerType,
      walletOwnerId: ownerId,
      referenceId: input.holdId,
      referenceType: "escrow_release",
      tenantId: context.tenantId,
      spaceId: context.spaceId,
      description: `Escrow release for hold ${input.holdId}`,
      createdAt: new Date().toISOString(),
    });
  }
  
  // Publish event
  const eventBus = context.container?.get("shifty.eventBus");
  if (eventBus) {
    eventBus.publish("shifty.escrow.released", {
      holdId: input.holdId,
      walletId,
      releasedAmountInCents: input.amountInCents,
      totalReleasedInCents: hold.releasedAmountInCents,
      status: hold.status,
    });
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ data: { hold, wallet }, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}