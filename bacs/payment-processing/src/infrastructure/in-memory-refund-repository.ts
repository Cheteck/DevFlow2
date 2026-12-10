/**
 * ⚠️ VOLATILE in-memory persistence — dev/test only, NOT acceptable for
 * financial data in production.
 *
 * Explicit in-memory adapter for the RefundRepository port, replicating the
 * historical Map semantics exactly (generated `ref-<uuid>` ids, status
 * `pending` on create, `amount || 0`, tenant-scoped reads, insertion order).
 * The Postgres repositories were removed as dead code on 2026-12-09 (zero
 * production consumers — routes never used them; git history retains them).
 * Reactivation path: a future explicit migration implementing these ports on
 * `@mosaix/orm` — never an implicit switch.
 */
import type { Refund, CreateRefundInput } from '../domain/models.js';
import type { RefundRepository } from '../domain/repositories.js';

export class VolatileRefundRepository implements RefundRepository {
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
      .map((id) => this.refunds.get(id))
      .filter((r): r is Refund => r !== undefined && r.tenantId === tenantId);
  }

  async findByPaymentId(paymentId: string, tenantId: string): Promise<Refund[]> {
    const tenantMap = this.byTenantPayment.get(tenantId);
    if (!tenantMap) return [];

    const refundIds = tenantMap.get(paymentId) || [];
    return refundIds
      .map((id) => this.refunds.get(id))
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
