/**
 * Shifty BAC — List Payment Intents
 * GET /api/shifty/payment-intents
 */

import type { PaymentIntent } from "../../domain/payment-intent-repository.port.js";

export async function listPaymentIntents(req: any, res: any, parsedUrl: any, context: any) {
  const query = parsedUrl.query || {};
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  
  if (!paymentIntents) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ data: [], meta: { requestId: context.requestId, timestamp: new Date().toISOString(), pagination: { cursor: null, hasMore: false, limit: 50 } } }) };
  }
  
  // Filter by tenant
  let filtered: PaymentIntent[] = await paymentIntents.listByTenant(context.tenantId);
  
  // Apply optional filters
  if (query.referenceType) filtered = filtered.filter(pi => pi.referenceType === query.referenceType);
  if (query.status) filtered = filtered.filter(pi => pi.status === query.status);
  if (query.provider) filtered = filtered.filter(pi => pi.provider === query.provider);
  if (query.dateFrom) filtered = filtered.filter(pi => new Date(pi.createdAt) >= new Date(query.dateFrom));
  if (query.dateTo) filtered = filtered.filter(pi => new Date(pi.createdAt) <= new Date(query.dateTo));
  
  // Sort by createdAt descending
  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  
  // Pagination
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
      meta: {
        requestId: context.requestId,
        timestamp: new Date().toISOString(),
        pagination: { cursor: nextCursor?.toString() || null, hasMore, limit },
      },
    }),
  };
}