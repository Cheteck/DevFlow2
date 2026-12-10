/**
 * Repository Ports for Financial Data Access
 * Defines the contract for data access with tenant isolation
 */

import type { Payment, Refund, TransactionLogEntry, CreatePaymentInput, CreateRefundInput } from './models.js';

export interface PaymentRepository {
  findById(id: string, tenantId: string): Promise<Payment | null>;
  findByOrderId(orderId: string, tenantId: string): Promise<Payment[]>;
  create(input: CreatePaymentInput, tenantId: string): Promise<Payment>;
  update(id: string, tenantId: string, data: Partial<Payment>): Promise<Payment | null>;
}

export interface RefundRepository {
  findById(id: string, tenantId: string): Promise<Refund | null>;
  findByOrderId(orderId: string, tenantId: string): Promise<Refund[]>;
  findByPaymentId(paymentId: string, tenantId: string): Promise<Refund[]>;
  create(input: CreateRefundInput, tenantId: string): Promise<Refund>;
  update(id: string, tenantId: string, data: Partial<Refund>): Promise<Refund | null>;
}

export interface TransactionLogRepository {
  findByOrderId(orderId: string, tenantId: string): Promise<TransactionLogEntry[]>;
  findByPaymentId(paymentId: string, tenantId: string): Promise<TransactionLogEntry[]>;
  findByRefundId(refundId: string, tenantId: string): Promise<TransactionLogEntry[]>;
  create(entry: Omit<TransactionLogEntry, 'id' | 'createdAt'>): Promise<TransactionLogEntry>;
  /** Tenant-scoped partial update (webhook status transitions). */
  update(id: string, tenantId: string, data: Partial<TransactionLogEntry>): Promise<TransactionLogEntry | null>;
}

/**
 * Idempotency store port.
 *
 * Legacy semantics preserved: entries are keyed by the caller's effective
 * idempotency key only (the historical Map was NOT tenant-scoped). The
 * use cases build that key; this port is a plain key/value contract.
 */
export interface IdempotencyRecord {
  processedAt: Date;
  result: unknown;
}

export interface IdempotencyStore {
  get(key: string): Promise<IdempotencyRecord | undefined>;
  set(key: string, record: IdempotencyRecord): Promise<void>;
}