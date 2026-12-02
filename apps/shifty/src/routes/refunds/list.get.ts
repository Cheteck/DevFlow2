/**
 * Shifty BAC — List Refunds
 * GET /api/shifty/refunds
 */

import type { Refund } from "../../domain/refund-repository.port.js";

export async function listRefunds(req: any, res: any, parsedUrl: any, context: any) {
  const query = parsedUrl.query || {};
  const refunds = context.container?.get("shifty.refunds");
  
  if (!refunds) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ data: [], meta: { requestId: context.requestId, timestamp: new Date().toISOString(), pagination: { cursor: null, hasMore: false, limit: 50 } } }) };
  }
  
  let filtered: Refund[] = await refunds.listByTenant(context.tenantId);
  
  if (query.paymentIntentId) filtered = filtered.filter(r => r.paymentIntentId === query.paymentIntentId);
  if (query.status) filtered = filtered.filter(r => r.status === query.status);
  if (query.dateFrom) filtered = filtered.filter(r => new Date(r.createdAt) >= new Date(query.dateFrom));
  if (query.dateTo) filtered = filtered.filter(r => new Date(r.createdAt) <= new Date(query.dateTo));
  
  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  
  const limit = Math.min(parseInt(query.limit) || 50, 100);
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