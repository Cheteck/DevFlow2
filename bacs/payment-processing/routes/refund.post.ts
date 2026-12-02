/**
 * POST /api/payments/refund — Traiter un remboursement pour une commande
 * Idempotent: repeated calls with same idempotency key return the same result.
 */

import type { ApiRouteHandler } from "@mosaix/api-runtime";
import * as crypto from "node:crypto";

interface RefundRequestBody {
  orderId: string;
  amount?: number; // Optional: partial refund if provided, full refund if omitted
  currency?: string;
  reason?: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

interface RefundResponse {
  success: boolean;
  refundId: string;
  orderId: string;
  amount: number;
  currency: string;
  status: "pending" | "processed" | "failed";
  processedAt: string;
  idempotencyReplayed?: boolean;
}

export async function refundPost(
  req: any,
  res: any,
  parsedUrl: any,
  context: any
): Promise<{ status: number; headers: Record<string, string>; body: string } | void> {
  if (req.method !== "POST") return false;
  if (parsedUrl.pathname !== "/api/payments/refund") return false;

  const idempotencyKey = context.idempotencyKey;
  const tenantId = context.tenantId;
  const config = context.container.get("payment-processing.config");
  const idempotencyStore = context.container.get("payment-processing.idempotencyStore");
  const transactionLog = context.container.get("payment-processing.transactionLog");

  try {
    const body = await parseBody(req) as RefundRequestBody;

    // Validation
    if (!body.orderId || typeof body.orderId !== "string") {
      return sendError(res, 400, "VALIDATION_ERROR", "orderId is required and must be a string");
    }
    if (body.amount !== undefined && (typeof body.amount !== "number" || body.amount <= 0)) {
      return sendError(res, 400, "VALIDATION_ERROR", "amount must be a positive number if provided");
    }
    if (!tenantId) {
      return sendError(res, 400, "TENANT_REQUIRED", "Tenant ID is required (x-tenant-id header)");
    }

    const currency = body.currency || config.defaultCurrency;
    const effectiveIdempotencyKey = idempotencyKey || body.idempotencyKey || `refund:${body.orderId}:${body.amount || "full"}:${currency}`;

    // Idempotency check
    const existing = idempotencyStore.get(effectiveIdempotencyKey);
    if (existing) {
      context.logger?.info("[payment-processing] Idempotent replay", { idempotencyKey: effectiveIdempotencyKey });
      return sendJson(res, 200, {
        ...existing.result,
        idempotencyReplayed: true
      } as RefundResponse);
    }

    // Process refund (integrate with commerce order service / PSP)
    const refundId = `ref-${crypto.randomUUID()}`;
    const result: RefundResponse = {
      success: true,
      refundId,
      orderId: body.orderId,
      amount: body.amount || 0, // Will be resolved from order
      currency,
      status: "pending",
      processedAt: new Date().toISOString()
    };

    // Store idempotency result
    idempotencyStore.set(effectiveIdempotencyKey, {
      processedAt: new Date(),
      result
    });

    // Log transaction
    transactionLog.push({
      id: `txn-${crypto.randomUUID()}`,
      type: "refund",
      refundId,
      orderId: body.orderId,
      tenantId,
      amount: body.amount || 0,
      currency,
      status: "pending",
      reason: body.reason,
      idempotencyKey: effectiveIdempotencyKey,
      metadata: body.metadata,
      createdAt: new Date().toISOString()
    });

    // Emit event for refund processing
    context.eventBackplane?.publish("payment.refund.initiated", {
      refundId,
      orderId: body.orderId,
      tenantId,
      amount: body.amount,
      currency,
      reason: body.reason,
      processedAt: result.processedAt
    });

    context.logger?.info("[payment-processing] Refund initiated", {
      refundId,
      orderId: body.orderId,
      tenantId,
      amount: body.amount,
      currency,
      reason: body.reason
    });

    return sendJson(res, 201, result);

  } catch (error) {
    context.logger?.error("[payment-processing] Refund processing failed", { error: String(error) });
    return sendError(res, 500, "INTERNAL_ERROR", "Failed to process refund");
  }
}

async function parseBody(req: any): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk: Buffer) => { data += chunk; });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch { reject(new Error("Invalid JSON body")); }
    });
    req.on("error", reject);
  });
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