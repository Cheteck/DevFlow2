/**
 * Shifty BAC — Get Refund
 * GET /api/shifty/refunds/:id
 */

export async function getRefund(req: any, res: any, parsedUrl: any, context: any) {
  const refundId = parsedUrl.pathname.split("/").pop();
  
  const refunds = context.container?.get("shifty.refunds");
  const refund = await refunds?.get(refundId);
  
  if (!refund || refund.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Refund not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ data: refund, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}