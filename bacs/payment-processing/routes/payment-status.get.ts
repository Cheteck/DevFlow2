/**
 * GET /api/payments/:orderId — Récupérer le statut de paiement d'une commande
 */

import type { ApiRouteHandler } from "@mosaix/api-runtime";

interface PaymentStatusResponse {
  orderId: string;
  payments: Array<{
    paymentId: string;
    amount: number;
    currency: string;
    status: "received" | "pending" | "failed" | "refunded" | "partially_refunded";
    processedAt: string;
    paymentMethod?: string;
  }>;
  refunds: Array<{
    refundId: string;
    amount: number;
    currency: string;
    status: "pending" | "processed" | "failed";
    reason?: string;
    processedAt: string;
  }>;
  totalReceived: number;
  totalRefunded: number;
  currency: string;
}

export async function paymentStatusGet(
  req: any,
  res: any,
  parsedUrl: any,
  context: any
): Promise<{ status: number; headers: Record<string, string>; body: string } | void> {
  if (req.method !== "GET") return false;

  // Extract orderId from path: /api/payments/:orderId
  const pathMatch = parsedUrl.pathname.match(/^\/api\/payments\/([^/]+)$/);
  if (!pathMatch) return false;
  const orderId = pathMatch[1];

  const tenantId = context.tenantId;
  const transactionLog = context.container.get("payment-processing.transactionLog");

  if (!tenantId) {
    return sendError(res, 400, "TENANT_REQUIRED", "Tenant ID is required (x-tenant-id header)");
  }

  try {
    // Filter transactions by orderId and tenantId
    const orderTransactions = transactionLog.filter((txn: any) =>
      txn.orderId === orderId && txn.tenantId === tenantId
    );

    if (orderTransactions.length === 0) {
      return sendError(res, 404, "NOT_FOUND", "No payment transactions found for this order");
    }

    const payments = orderTransactions
      .filter((txn: any) => txn.type === "receipt")
      .map((txn: any) => ({
        paymentId: txn.paymentId,
        amount: txn.amount,
        currency: txn.currency,
        status: txn.status,
        processedAt: txn.createdAt,
        paymentMethod: txn.metadata?.paymentMethod
      }));

    const refunds = orderTransactions
      .filter((txn: any) => txn.type === "refund")
      .map((txn: any) => ({
        refundId: txn.refundId,
        amount: txn.amount,
        currency: txn.currency,
        status: txn.status,
        reason: txn.reason,
        processedAt: txn.createdAt
      }));

    const totalReceived = payments.reduce((sum: number, p: any) => sum + p.amount, 0);
    const totalRefunded = refunds.reduce((sum: number, r: any) => sum + r.amount, 0);
    const currency = payments[0]?.currency || refunds[0]?.currency || "EUR";

    const response: PaymentStatusResponse = {
      orderId,
      payments,
      refunds,
      totalReceived,
      totalRefunded,
      currency
    };

    context.logger?.info("[payment-processing] Payment status retrieved", { orderId, tenantId, paymentCount: payments.length, refundCount: refunds.length });

    return sendJson(res, 200, response);

  } catch (error) {
    context.logger?.error("[payment-processing] Payment status retrieval failed", { error: String(error), orderId });
    return sendError(res, 500, "INTERNAL_ERROR", "Failed to retrieve payment status");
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