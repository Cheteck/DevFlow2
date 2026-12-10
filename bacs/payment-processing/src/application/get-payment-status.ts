/**
 * Use case GetPaymentStatus — ex-logique de `GET /api/payments/:orderId`.
 *
 * Filtrage et totaux historiques préservés : entrées du journal de la commande
 * pour le tenant, receipts → `payments` (paymentMethod lu dans
 * `metadata.paymentMethod`), refunds → `refunds` (reason portée par l'entrée),
 * totaux par somme, devise du premier paiement/remboursement sinon `EUR`.
 * Aucune entrée → erreur NOT_FOUND ; tenant absent → TENANT_REQUIRED (avant lecture).
 */
import { PaymentNotFoundError, TenantRequiredError } from '../domain/errors.js';
import type { PaymentStatus, RefundStatus } from '../domain/models.js';
import type { PaymentProcessingDeps, PaymentExecutionEffects } from './ports.js';

export interface PaymentStatusPaymentItem {
  paymentId: string | undefined;
  amount: number;
  currency: string;
  status: PaymentStatus;
  processedAt: string;
  paymentMethod: string | undefined;
}

export interface PaymentStatusRefundItem {
  refundId: string | undefined;
  amount: number;
  currency: string;
  status: RefundStatus;
  reason: string | undefined;
  processedAt: string;
}

export interface PaymentStatusResult {
  orderId: string;
  payments: PaymentStatusPaymentItem[];
  refunds: PaymentStatusRefundItem[];
  totalReceived: number;
  totalRefunded: number;
  currency: string;
}

export interface GetPaymentStatusCommand {
  readonly tenantId?: string;
  readonly orderId: string;
}

export class GetPaymentStatusUseCase {
  constructor(private readonly deps: PaymentProcessingDeps) {}

  async execute(
    command: GetPaymentStatusCommand,
    effects: PaymentExecutionEffects = {},
  ): Promise<PaymentStatusResult> {
    if (!command.tenantId) {
      throw new TenantRequiredError();
    }
    const { tenantId, orderId } = command;

    const orderTransactions = await this.deps.transactionLog.findByOrderId(orderId, tenantId);

    if (orderTransactions.length === 0) {
      throw new PaymentNotFoundError();
    }

    const payments: PaymentStatusPaymentItem[] = orderTransactions
      .filter((txn) => txn.type === 'receipt')
      .map((txn) => ({
        paymentId: txn.paymentId,
        amount: txn.amount,
        currency: txn.currency,
        status: txn.status as PaymentStatus,
        processedAt: txn.createdAt,
        paymentMethod: txn.metadata?.paymentMethod as string | undefined,
      }));

    const refunds: PaymentStatusRefundItem[] = orderTransactions
      .filter((txn) => txn.type === 'refund')
      .map((txn) => ({
        refundId: txn.refundId,
        amount: txn.amount,
        currency: txn.currency,
        status: txn.status as RefundStatus,
        reason: txn.reason,
        processedAt: txn.createdAt,
      }));

    const totalReceived = payments.reduce((sum, p) => sum + p.amount, 0);
    const totalRefunded = refunds.reduce((sum, r) => sum + r.amount, 0);
    const currency = payments[0]?.currency || refunds[0]?.currency || 'EUR';

    effects.logger?.info?.('[payment-processing] Payment status retrieved', {
      orderId,
      tenantId,
      paymentCount: payments.length,
      refundCount: refunds.length,
    });

    return {
      orderId,
      payments,
      refunds,
      totalReceived,
      totalRefunded,
      currency,
    };
  }
}
