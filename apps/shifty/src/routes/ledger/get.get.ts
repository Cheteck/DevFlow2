/**
 * Shifty BAC — Get Ledger Entries
 * GET /api/shifty/ledger
 */

export async function listLedgerEntries(req: any, res: any, parsedUrl: any, context: any) {
  const query = parsedUrl.query || {};
  const financialEntries = context.container?.get("shifty.financialEntries");
  
  if (!financialEntries) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ data: [], meta: { requestId: context.requestId, timestamp: new Date().toISOString(), pagination: { cursor: null, hasMore: false, limit: 100 } } }) };
  }
  
  // Filter by tenant
  let filtered = await financialEntries.listByTenant(context.tenantId);
  
  // Apply optional filters
  if (query.walletId) filtered = filtered.filter((e: any) => e.walletId === query.walletId);
  if (query.type) filtered = filtered.filter((e: any) => e.type === query.type);
  if (query.referenceType) filtered = filtered.filter((e: any) => e.referenceType === query.referenceType);
  if (query.referenceId) filtered = filtered.filter((e: any) => e.referenceId === query.referenceId);
  if (query.dateFrom) filtered = filtered.filter((e: any) => new Date(e.createdAt) >= new Date(query.dateFrom));
  if (query.dateTo) filtered = filtered.filter((e: any) => new Date(e.createdAt) <= new Date(query.dateTo));
  
  // Sort by createdAt descending
  filtered.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  
  // Pagination
  const limit = Math.min(parseInt(query.limit) || 100, 500);
  const cursor = query.cursor ? parseInt(query.cursor) : 0;
  const page = filtered.slice(cursor, cursor + limit);
  const hasMore = cursor + limit < filtered.length;
  const nextCursor = hasMore ? cursor + limit : null;
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      data: page,
      meta: { requestId: context.requestId, timestamp: new Date().toISOString(), pagination: { cursor: nextCursor?.toString() || null, hasMore, limit } },
    }),
  };
}