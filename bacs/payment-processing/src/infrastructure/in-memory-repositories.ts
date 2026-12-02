/**
 * In-Memory Repository Implementations for Testing
 * Includes explicit tenant scoping to verify isolation logic
 */

import type { Payment, Refund, TransactionLogEntry, CreatePaymentInput, CreateRefundInput } from '../domain/models.js';
import type { PaymentRepository, RefundRepository, TransactionLogRepository } from '../domain/repositories.js';

export class InMemoryPaymentRepository implements PaymentRepository {
  private payments: Map<string, Payment> = new Map();
  private byTenantOrder: Map<string, Map<string, string[]>> = new Map(); // tenantId -> orderId -> paymentIds

  async findById(id: string, tenantId: string): Promise<Payment | null> {
    const payment = this.payments.get(id);
    if (!payment || payment.tenantId !== tenantId) {
      return null; // Tenant isolation: don't return cross-tenant data
    }
    return payment;
  }

  async findByOrderId(orderId: string, tenantId: string): Promise<Payment[]> {
    const tenantMap = this.byTenantOrder.get(tenantId);
    if (!tenantMap) return [];
    
    const paymentIds = tenantMap.get(orderId) || [];
    return paymentIds
      .map(id => this.payments.get(id))
      .filter((p): p is Payment => p !== undefined && p.tenantId === tenantId);
  }

  async create(input: CreatePaymentInput, tenantId: string): Promise<Payment> {
    const id = `pay-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    
    const payment: Payment = {
      id,
      tenantId,
      orderId: input.orderId,
      amount: input.amount,
      currency: input.currency,
      status: 'received',
      paymentMethod: input.paymentMethod,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata || {},
      createdAt: now,
      updatedAt: now,
    };

    this.payments.set(id, payment);
    
    // Index by tenant + orderId
    if (!this.byTenantOrder.has(tenantId)) {
      this.byTenantOrder.set(tenantId, new Map());
    }
    const orderMap = this.byTenantOrder.get(tenantId)!;
    if (!orderMap.has(input.orderId)) {
      orderMap.set(input.orderId, []);
    }
    orderMap.get(input.orderId)!.push(id);

    return payment;
  }

  async update(id: string, tenantId: string, data: Partial<Payment>): Promise<Payment | null> {
    const payment = this.payments.get(id);
    if (!payment || payment.tenantId !== tenantId) {
      return null; // Tenant isolation
    }
    
    const updated = { ...payment, ...data, updatedAt: new Date().toISOString() };
    this.payments.set(id, updated);
    return updated;
  }

  // Test helper
  clear(): void {
    this.payments.clear();
    this.byTenantOrder.clear();
  }

  // Test helper - get all for verification
  getAll(): Payment[] {
    return Array.from(this.payments.values());
  }
}

export class InMemoryRefundRepository implements RefundRepository {
  private refunds: Map<string, Refund> = new Map();
  private byTenantOrder: Map<string, Map<string, string[]>> = new Map(); // tenantId -> orderId -> refundIds
  private byTenantPayment: Map<string, Map<string, string[]>> = new Map(); // tenantId -> paymentId -> refundIds

  async findById(id: string, tenantId: string): Promise<Refund | null> {
    const refund = this.refunds.get(id);
    if (!refund || refund.tenantId !== tenantId) {
      return null;
    }
    return refund;
  }

  async findByOrderId(orderId: string, tenantId: string): Promise<Refund[]> {
    const tenantMap = this.byTenantOrder.get(tenantId);
    if (!tenantMap) return [];
    
    const refundIds = tenantMap.get(orderId) || [];
    return refundIds
      .map(id => this.refunds.get(id))
      .filter((r): r is Refund => r !== undefined && r.tenantId === tenantId);
  }

  async findByPaymentId(paymentId: string, tenantId: string): Promise<Refund[]> {
    const tenantMap = this.byTenantPayment.get(tenantId);
    if (!tenantMap) return [];
    
    const refundIds = tenantMap.get(paymentId) || [];
    return refundIds
      .map(id => this.refunds.get(id))
      .filter((r): r is Refund => r !== undefined && r.tenantId === tenantId);
  }

  async create(input: CreateRefundInput, tenantId: string): Promise<Refund> {
    const id = `ref-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    
    const refund: Refund = {
      id,
      tenantId,
      orderId: input.orderId,
      amount: input.amount || 0,
      currency: input.currency,
      status: 'pending',
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata || {},
      createdAt: now,
      updatedAt: now,
    };

    this.refunds.set(id, refund);
    
    // Index by tenant + orderId
    if (!this.byTenantOrder.has(tenantId)) {
      this.byTenantOrder.set(tenantId, new Map());
    }
    const orderMap = this.byTenantOrder.get(tenantId)!;
    if (!orderMap.has(input.orderId)) {
      orderMap.set(input.orderId, []);
    }
    orderMap.get(input.orderId)!.push(id);

    return refund;
  }

  async update(id: string, tenantId: string, data: Partial<Refund>): Promise<Refund | null> {
    const refund = this.refunds.get(id);
    if (!refund || refund.tenantId !== tenantId) {
      return null;
    }
    
    const updated = { ...refund, ...data, updatedAt: new Date().toISOString() };
    this.refunds.set(id, updated);
    return updated;
  }

  // Test helper
  clear(): void {
    this.refunds.clear();
    this.byTenantOrder.clear();
    this.byTenantPayment.clear();
  }

  getAll(): Refund[] {
    return Array.from(this.refunds.values());
  }
}

export class InMemoryTransactionLogRepository implements TransactionLogRepository {
  private transactions: Map<string, TransactionLogEntry> = new Map();
  private byTenantOrder: Map<string, Map<string, string[]>> = new Map();
  private byTenantPayment: Map<string, Map<string, string[]>> = new Map();
  private byTenantRefund: Map<string, Map<string, string[]>> = new Map();

  async findByOrderId(orderId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    const tenantMap = this.byTenantOrder.get(tenantId);
    if (!tenantMap) return [];
    
    const txnIds = tenantMap.get(orderId) || [];
    return txnIds
      .map(id => this.transactions.get(id))
      .filter((t): t is TransactionLogEntry => t !== undefined && t.tenantId === tenantId);
  }

  async findByPaymentId(paymentId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    const tenantMap = this.byTenantPayment.get(tenantId);
    if (!tenantMap) return [];
    
    const txnIds = tenantMap.get(paymentId) || [];
    return txnIds
      .map(id => this.transactions.get(id))
      .filter((t): t is TransactionLogEntry => t !== undefined && t.tenantId === tenantId);
  }

  async findByRefundId(refundId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    const tenantMap = this.byTenantRefund.get(tenantId);
    if (!tenantMap) return [];
    
    const txnIds = tenantMap.get(refundId) || [];
    return txnIds
      .map(id => this.transactions.get(id))
      .filter((t): t is TransactionLogEntry => t !== undefined && t.tenantId === tenantId);
  }

  async create(entry: Omit<TransactionLogEntry, 'id' | 'createdAt'>): Promise<TransactionLogEntry> {
    const id = `txn-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    
    const transaction: TransactionLogEntry = {
      ...entry,
      id,
      createdAt,
    };

    this.transactions.set(id, transaction);
    
    // Index by tenant + orderId
    if (!this.byTenantOrder.has(entry.tenantId)) {
      this.byTenantOrder.set(entry.tenantId, new Map());
    }
    const orderMap = this.byTenantOrder.get(entry.tenantId)!;
    if (!orderMap.has(entry.orderId)) {
      orderMap.set(entry.orderId, []);
    }
    orderMap.get(entry.orderId)!.push(id);

    // Index by paymentId
    if (entry.paymentId) {
      if (!this.byTenantPayment.has(entry.tenantId)) {
        this.byTenantPayment.set(entry.tenantId, new Map());
      }
      const paymentMap = this.byTenantPayment.get(entry.tenantId)!;
      if (!paymentMap.has(entry.paymentId)) {
        paymentMap.set(entry.paymentId, []);
      }
      paymentMap.get(entry.paymentId)!.push(id);
    }

    // Index by refundId
    if (entry.refundId) {
      if (!this.byTenantRefund.has(entry.tenantId)) {
        this.byTenantRefund.set(entry.tenantId, new Map());
      }
      const refundMap = this.byTenantRefund.get(entry.tenantId)!;
      if (!refundMap.has(entry.refundId)) {
        refundMap.set(entry.refundId, []);
      }
      refundMap.get(entry.refundId)!.push(id);
    }

    return transaction;
  }

  clear(): void {
    this.transactions.clear();
    this.byTenantOrder.clear();
    this.byTenantPayment.clear();
    this.byTenantRefund.clear();
  }

  getAll(): TransactionLogEntry[] {
    return Array.from(this.transactions.values());
  }
}