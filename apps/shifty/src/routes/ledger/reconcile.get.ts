/**
 * Shifty BAC — Reconcile Ledger
 * GET /api/shifty/ledger/reconcile
 */

export async function reconcileLedger(req: any, res: any, parsedUrl: any, context: any) {
  const query = parsedUrl.query || {};
  const financialEntries = context.container?.get("shifty.financialEntries");
  const wallets = context.container?.get("shifty.wallets");
  
  if (!financialEntries || !wallets) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ data: { discrepancies: [], summary: { totalEntries: 0, totalWallets: 0, balanced: true } }, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Filter entries by tenant
  const entries = await financialEntries.listByTenant(context.tenantId);
  
  // Calculate balances from ledger entries per wallet
  const calculatedBalances: Record<string, number> = {};
  for (const entry of entries) {
    if (!calculatedBalances[entry.walletId]) calculatedBalances[entry.walletId] = 0;
    calculatedBalances[entry.walletId] += entry.amountInCents;
  }
  
  // Compare with actual wallet balances
  const discrepancies = [];
  for (const [walletId, calculatedBalance] of Object.entries(calculatedBalances)) {
    const wallet = await wallets.get(walletId);
    if (wallet) {
      const actualBalance = wallet.balanceInCents + (wallet.escrowBalanceInCents || 0);
      if (actualBalance !== calculatedBalance) {
        discrepancies.push({
          walletId,
          ownerId: wallet.ownerId,
          ownerType: wallet.ownerType,
          actualBalance,
          calculatedBalance,
          difference: actualBalance - calculatedBalance,
        });
      }
    }
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      data: {
        discrepancies,
        summary: {
          totalEntries: entries.length,
          totalWallets: await wallets.count(),
          balanced: discrepancies.length === 0,
        },
      },
      meta: { requestId: context.requestId, timestamp: new Date().toISOString() },
    }),
  };
}