/**
 * Shifty BAC — Provider Webhook Handler
 * POST /api/shifty/webhooks/:provider
 */

export async function providerWebhook(req: any, res: any, parsedUrl: any, context: any) {
  const pathParts = parsedUrl.pathname.split("/");
  const provider = pathParts[pathParts.length - 1];
  
  let body = "";
  for await (const chunk of req) { body += chunk; }
  
  const signature = req.headers["x-webhook-signature"] || req.headers["stripe-signature"] || "";
  const timestamp = req.headers["x-webhook-timestamp"] || "";
  
  const idempotencyStore = context.container?.get("shifty.idempotencyStore");
  const webhookEvents = context.container?.get("shifty.webhookEvents");
  const eventBus = context.container?.get("shifty.eventBus");
  
  // Verify signature (simplified - in production use provider-specific verification)
  const webhookConfig = context.container?.get("shifty.config")?.webhooks?.[provider];
  if (webhookConfig?.secret && signature) {
    // In real implementation: verify HMAC signature using Web Crypto API
    const encoder = new TextEncoder();
    const keyData = encoder.encode(webhookConfig.secret);
    const key = await crypto.subtle.importKey("raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    const messageData = encoder.encode(body + timestamp);
    const signatureBuffer = await crypto.subtle.sign("HMAC", key, messageData);
    const expectedSignature = Array.from(new Uint8Array(signatureBuffer)).map(b => b.toString(16).padStart(2, "0")).join("");
    if (signature !== expectedSignature) {
      return { status: 401, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "INVALID_SIGNATURE", message: "Invalid webhook signature", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
    }
  }
  
  // Parse webhook payload
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return { status: 400, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Invalid webhook payload", requestId: context.requestId, timestamp: new Date().toISOString() } }) };
  }
  
  // Check idempotency
  const eventId = payload.id || payload.event_id || crypto.randomUUID();
  const idempotencyKey = `webhook:${provider}:${eventId}`;
  
  if (await idempotencyStore?.has(idempotencyKey)) {
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ received: true }) };
  }
  
  // Store webhook event
  const webhookEvent = {
    id: eventId,
    provider,
    type: payload.type || payload.event_type,
    payload,
    signature,
    verified: true,
    processedAt: new Date().toISOString(),
    tenantId: context.tenantId,
    spaceId: context.spaceId,
  };
  
  if (webhookEvents) await webhookEvents.save(webhookEvent);
  if (idempotencyStore) await idempotencyStore.set(idempotencyKey, { processedAt: new Date(), result: webhookEvent });
  
  // Route to appropriate handler based on event type
  if (eventBus) {
    const eventType = payload.type || payload.event_type;
    
    switch (eventType) {
      case "payment_intent.succeeded":
      case "charge.succeeded":
      case "payment_intent.payment_failed":
      case "charge.failed":
        eventBus.publish("shifty.payment_intent.provider_event", {
          provider,
          eventType,
          providerEventId: eventId,
          paymentIntentId: payload.data?.object?.id || payload.data?.object?.payment_intent,
          payload,
        });
        break;
        
      case "refund.succeeded":
      case "refund.failed":
        eventBus.publish("shifty.refund.provider_event", {
          provider,
          eventType,
          providerEventId: eventId,
          refundId: payload.data?.object?.id,
          payload,
        });
        break;
        
      case "payout.paid":
      case "payout.failed":
        eventBus.publish("shifty.payout.provider_event", {
          provider,
          eventType,
          providerEventId: eventId,
          payoutId: payload.data?.object?.id,
          payload,
        });
        break;
        
      default:
        eventBus.publish("shifty.webhook.received", {
          provider,
          eventType,
          providerEventId: eventId,
          payload,
        });
    }
  }
  
  return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ received: true }) };
}