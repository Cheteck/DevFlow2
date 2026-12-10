/**
 * Financial Domain Models for Payment Processing
 * All models include tenantId for isolation
 */

export type PaymentStatus = 'received' | 'pending' | 'failed' | 'refunded' | 'partially_refunded';
export type RefundStatus = 'pending' | 'processed' | 'failed';

export interface Payment {
  id: string;
  tenantId: string;
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  paymentMethod?: string;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Refund {
  id: string;
  tenantId: string;
  orderId: string;
  paymentId?: string;
  amount: number;
  currency: string;
  status: RefundStatus;
  reason?: string;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  processedAt?: string;
}

export interface TransactionLogEntry {
  id: string;
  type: 'receipt' | 'refund';
  tenantId: string;
  paymentId?: string;
  refundId?: string;
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus | RefundStatus;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  /** Legacy refund reason carried on the log entry (surfaced by payment status). */
  reason?: string;
  /** Legacy webhook stamp recorded on successful payment transitions. */
  processedAt?: string;
}

export interface CreatePaymentInput {
  orderId: string;
  amount: number;
  currency: string;
  paymentMethod?: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface CreateRefundInput {
  orderId: string;
  amount?: number;
  currency: string;
  reason?: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}