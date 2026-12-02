/**
 * POST /api/payments/webhook — Webhook de notification PSP (Stripe, SATIM, etc.)
 * Validates HMAC signature, processes payment events, updates transaction status.
 */

import type { ApiRouteHandler } from "@mosaix/api-runtime";
import * as crypto from "node:crypto";

interface PspWebhookEvent {
  id: string;
  type: string;
  data: {
    orderId?: string;
    paymentId?: string;
    refundId?: string;
    amount?: number;
    currency?: string;
    status?: string;
    metadata?: Record<string, unknown>;
  };
  created: number;
}

export async function webhookPost(
  req: any,
  res: any,
  parsedUrl: any,
  context: any
): Promise<{ status: number; headers: Record<string, string>; body: string } | void> {
  if (req.method !== "POST") return false;
  if (parsedUrl.pathname !== "/api/payments/webhook") return false;

  const config = context.container.get("payment-processing.config");
  const transactionLog = context.container.get("payment-processing.transactionLog");

  try {
    // Read raw body for signature verification
    const rawBody = await readRawBody(req);
    const signatureHeader = req.headers["x-psp-signature"] || req.headers["stripe-signature"] || req.headers["satim-signature"];
    const webhookSecret = config.webhookSecret || process.env.PSP_WEBHOOK_SECRET;

    // Mandatory signature verification (fail-closed)
    if (!signatureHeader || !webhookSecret) {
      context.logger?.warn("[payment-processing] Webhook missing signature or secret");
      return sendError(res, 401, "MISSING_SIGNATURE", "Webhook signature verification required");
    }

    const isValid = verifySignature(rawBody, signatureHeader, webhookSecret);
    if (!isValid) {
      context.logger?.warn("[payment-processing] Invalid webhook signature");
      return sendError(res, 401, "INVALID_SIGNATURE", "Invalid webhook signature");
    }

    const event = JSON.parse(rawBody || "{}") as PspWebhookEvent;
    if (!event.type || !event.id) {
      return sendError(res, 400, "INVALID_EVENT", "Invalid webhook event payload");
    }

    context.logger?.info("[payment-processing] Webhook received", { eventId: event.id, type: event.type });

    // Process event based on type
    await processWebhookEvent(event, context, transactionLog);

    // Acknowledge receipt
    return sendJson(res, 200, {
      received: true,
      eventId: event.id,
      processedAt: new Date().toISOString()
    });

  } catch (error) {
    context.logger?.error("[payment-processing] Webhook processing failed", { error: String(error) });
    return sendError(res, 500, "WEBHOOK_PROCESSING_FAILED", "Failed to process webhook");
  }
}

async function readRawBody(req: any): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    const maxBytes = 512 * 1024; // 512 KB
    let receivedBytes = 0;

    req.on("data", (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > maxBytes) {
        req.destroy();
        reject(new Error("Payload too large"));
        return;
      }
      data += chunk;
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function verifySignature(rawBody: string, signatureHeader: string, secret: string): boolean {
  try {
    // Support Stripe format: "t=timestamp,v1=hash"
    let signature = signatureHeader;
    if (signatureHeader.includes("v1=")) {
      const parts = signatureHeader.split(",");
      const v1Part = parts.find((p: string) => p.startsWith("v1="));
      if (v1Part) {
        signature = v1Part.substring(3);
      }
    }

    // Support SATIM format: "sha256=<hex>" or raw hex
    if (signature.startsWith("sha256=")) {
      signature = signature.slice("sha256=".length);
    }

    const hmac = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
    return crypto.timingSafeEqual(Buffer.from(hmac, "hex"), Buffer.from(signature, "hex"));
  } catch {
    return false;
  }
}

async function processWebhookEvent(
  event: PspWebhookEvent,
  context: any,
  transactionLog: any[]
): Promise<void> {
  const { type, data } = event;
  const tenantId = data.metadata?.tenantId || context.tenantId;

  switch (type) {
    case "payment_intent.succeeded":
    case "charge.succeeded":
    case "checkout.session.completed":
      if (data.paymentId && data.orderId) {
        // Update payment status to received
        const txn = transactionLog.find(t => t.paymentId === data.paymentId);
        if (txn) {
          txn.status = "received";
          txn.processedAt = new Date().toISOString();
        }
        // Emit event for order service
        context.eventBackplane?.publish("payment.received", {
          paymentId: data.paymentId,
          orderId: data.orderId,
          tenantId,
          amount: data.amount,
          currency: data.currency,
          processedAt: new Date().toISOString()
        });
      }
      break;

    case "payment_intent.failed":
    case "charge.failed":
      if (data.paymentId) {
        const txn = transactionLog.find(t => t.paymentId === data.paymentId);
        if (txn) {
          txn.status = "failed";
        }
        context.eventBackplane?.publish("payment.failed", {
          paymentId: data.paymentId,
          orderId: data.orderId,
          tenantId,
          reason: data.metadata?.failureReason
        });
      }
      break;

    case "charge.refunded":
    case "refund.succeeded":
      if (data.refundId && data.orderId) {
        const txn = transactionLog.find(t => t.refundId === data.refundId);
        if (txn) {
          txn.status = "processed";
        }
        context.eventBackplane?.publish("payment.refund.completed", {
          refundId: data.refundId,
          orderId: data.orderId,
          tenantId,
          amount: data.amount,
          currency: data.currency
        });
      }
      break;

    case "refund.failed":
      if (data.refundId) {
        const txn = transactionLog.find(t => t.refundId === data.refundId);
        if (txn) {
          txn.status = "failed";
        }
        context.eventBackplane?.publish("payment.refund.failed", {
          refundId: data.refundId,
          orderId: data.orderId,
          tenantId
        });
      }
      break;

    default:
      context.logger?.info("[payment-processing] Unhandled webhook event type", { type });
  }
}

function sendJson(res: any, status: number, data: unknown): { status: number; headers: Record<string, string>; body: string } {
  return {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(data)
  };
}

function sendError(res: any, status: number, code: string, message: string): { status: number; headers: Record<string, string>; body: string } {
  return sendJson(res, status, { error: { code, message } });
}