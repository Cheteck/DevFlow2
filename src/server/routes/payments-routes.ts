/**
 * @server/routes — Webhook billetterie P5.3.2.
 *
 * POST /api/payments/billetterie/webhook/:provider
 * Lit le corps BRUT (la signature HMAC porte sur rawBody+timestamp, comme le
 * webhook Shifty historique — jamais un JSON reparsé/resérialisé), délègue à
 * l'orchestrateur (payment-confirmation-wiring) et mappe les refus typés :
 * secret absent ⇒ 503, signature invalide ⇒ 401, payload invalide ⇒ 400.
 * Une confirmation refusée après paiement est un état terminal tracé
 * (orphelin durable) ⇒ 200 {outcome:"orphan"} : le provider ne doit pas
 * rejouer indéfiniment un événement déjà traité.
 */

import type * as http from "node:http";
import {
  PaymentOrchestrationRefusedError,
  type PaymentConfirmationOrchestrator,
} from "../payment-confirmation-wiring.js";

const MAX_BODY_BYTES = 1_000_000;

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data, "utf-8"),
  });
  res.end(data);
}

async function readRawBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new Error("Webhook body too large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function headerValue(req: http.IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export async function handleBilletterieWebhook(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  provider: string,
  orchestrator: PaymentConfirmationOrchestrator,
): Promise<void> {
  let rawBody: string;
  try {
    rawBody = await readRawBody(req);
  } catch {
    sendJson(res, 400, { error: "Corps webhook illisible ou trop volumineux." });
    return;
  }
  let paymentIntentId: string | undefined;
  try {
    const parsed = JSON.parse(rawBody) as Record<string, unknown>;
    const candidate =
      parsed["paymentIntentId"] ?? parsed["payment_intent_id"] ?? parsed["intentId"];
    if (typeof candidate === "string" && candidate.trim()) paymentIntentId = candidate.trim();
  } catch {
    // L'orchestrateur tranchera invalid_payload avec le refus typé.
  }
  try {
    const result = await orchestrator.handleBilletteriePayment({
      provider,
      rawBody,
      signature: headerValue(req, "x-webhook-signature") ?? headerValue(req, "stripe-signature"),
      timestamp: headerValue(req, "x-webhook-timestamp"),
      paymentIntentId,
    });
    sendJson(res, 200, { success: true, ...result });
  } catch (err) {
    if (err instanceof PaymentOrchestrationRefusedError) {
      const status =
        err.code === "missing_webhook_secret" ? 503 : err.code === "invalid_signature" ? 401 : 400;
      sendJson(res, status, { error: err.message, code: err.code });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, 500, { error: message });
  }
}
