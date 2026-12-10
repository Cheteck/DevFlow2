/**
 * ⚠️ VOLATILE in-memory persistence — dev/test only, NOT acceptable for
 * financial data in production.
 *
 * Explicit in-memory adapter for the TransactionLogRepository port,
 * replicating the historical transaction-log array semantics exactly
 * (generated `txn-<uuid>` ids, insertion order preserved for status
 * filtering/totals, tenant-scoped reads). The Postgres repositories were
 * removed as dead code on 2026-12-09 (zero production consumers — routes
 * never used them; git history retains them). Reactivation path: a future
 * explicit migration implementing these ports on `@mosaix/orm` — never an
 * implicit switch.
 */
import type { TransactionLogEntry } from '../domain/models.js';
import type { TransactionLogRepository } from '../domain/repositories.js';

export class VolatileTransactionLogRepository implements TransactionLogRepository {
  private transactions: Map<string, TransactionLogEntry> = new Map();
  private byTenantOrder: Map<string, Map<string, string[]>> = new Map();
  private byTenantPayment: Map<string, Map<string, string[]>> = new Map();
  private byTenantRefund: Map<string, Map<string, string[]>> = new Map();

  async findByOrderId(orderId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    const tenantMap = this.byTenantOrder.get(tenantId);
    if (!tenantMap) return [];

    const txnIds = tenantMap.get(orderId) || [];
    return txnIds
      .map((id) => this.transactions.get(id))
      .filter((t): t is TransactionLogEntry => t !== undefined && t.tenantId === tenantId);
  }

  async findByPaymentId(paymentId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    const tenantMap = this.byTenantPayment.get(tenantId);
    if (!tenantMap) return [];

    const txnIds = tenantMap.get(paymentId) || [];
    return txnIds
      .map((id) => this.transactions.get(id))
      .filter((t): t is TransactionLogEntry => t !== undefined && t.tenantId === tenantId);
  }

  async findByRefundId(refundId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    const tenantMap = this.byTenantRefund.get(tenantId);
    if (!tenantMap) return [];

    const txnIds = tenantMap.get(refundId) || [];
    return txnIds
      .map((id) => this.transactions.get(id))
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

  async update(
    id: string,
    tenantId: string,
    data: Partial<TransactionLogEntry>,
  ): Promise<TransactionLogEntry | null> {
    const transaction = this.transactions.get(id);
    if (!transaction || transaction.tenantId !== tenantId) {
      return null;
    }

    const updated = { ...transaction, ...data };
    this.transactions.set(id, updated);
    return updated;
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
