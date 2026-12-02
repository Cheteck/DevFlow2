/**
 * Shifty BAC — Get Wallet Balance
 * GET /api/shifty/ledger/balance
 */

export async function getWalletBalance(req: any, res: any, parsedUrl: any, context: any) {
  const query = parsedUrl.query || {};
  const wallets = context.container?.get("shifty.wallets");
  
  if (!wallets) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ data: [], meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  let filtered = await wallets.listByTenant(context.tenantId);
  
  if (query.ownerType) filtered = filtered.filter((w: any) => w.ownerType === query.ownerType);
  if (query.ownerId) filtered = filtered.filter((w: any) => w.ownerId === query.ownerId);
  
  const balances = filtered.map((w: any) => ({
    walletId: w.id,
    ownerId: w.ownerId,
    ownerType: w.ownerType,
    balanceInCents: w.balanceInCents,
    escrowBalanceInCents: w.escrowBalanceInCents || 0,
    currency: w.currency,
    updatedAt: w.updatedAt,
  }));
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ data: balances, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}