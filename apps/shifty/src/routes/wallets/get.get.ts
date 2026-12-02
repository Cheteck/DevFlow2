/**
 * Shifty BAC — Get Wallet
 * GET /api/shifty/wallets/:ownerType/:ownerId
 */

export async function getWallet(req: any, res: any, parsedUrl: any, context: any) {
  const pathParts = parsedUrl.pathname.split("/");
  const ownerType = pathParts[pathParts.length - 2];
  const ownerId = pathParts[pathParts.length - 1];
  
  const wallets = context.container?.get("shifty.wallets");
  const walletId = `wal-${ownerType}:${ownerId}`;
  const wallet = await wallets?.get(walletId);
  
  if (!wallet) {
    // Create default wallet if not exists (for demo purposes)
    const defaultWallet = {
      id: walletId,
      ownerId,
      ownerType,
      balanceInCents: 0,
      currency: "EUR",
      isEscrowEnabled: ownerType === "space",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    
    if (wallets) await wallets.save(defaultWallet);
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ data: defaultWallet, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Check tenant isolation
  if (wallet.tenantId && wallet.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Wallet not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ data: wallet, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}