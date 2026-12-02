/**
 * Shifty BAC — Get Payment Intent
 * GET /api/shifty/payment-intents/:id
 */

export async function getPaymentIntent(req: any, res: any, parsedUrl: any, context: any) {
  const paymentIntentId = parsedUrl.pathname.split("/").pop();
  
  const paymentIntents = context.container?.get("shifty.paymentIntents");
  const paymentIntent = await paymentIntents?.get(paymentIntentId);
  
  if (!paymentIntent || paymentIntent.tenantId !== context.tenantId) {
    return { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Payment intent not found", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ data: paymentIntent, meta: { requestId: context.requestId, timestamp: new Date().toISOString() } }),
  };
}