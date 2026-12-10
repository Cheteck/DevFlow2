/**
 * ⚠️ VOLATILE in-memory persistence — dev/test only, NOT acceptable for
 * financial data in production.
 *
 * Explicit in-memory adapter for the PaymentRepository port, replicating the
 * historical Map semantics exactly (generated `pay-<uuid>` ids, status
 * `received` on create, tenant-scoped reads, insertion order). The Postgres
 * repositories were removed as dead code on 2026-12-09 (zero production
 * consumers — routes never used them; git history retains them). Reactivation
 * path: a future explicit migration implementing these ports on
 * `@mosaix/orm` — never an implicit switch.
 */
import type { Payment, CreatePaymentInput } from '../domain/models.js';
import type { PaymentRepository } from '../domain/repositories.js';

export class VolatilePaymentRepository implements PaymentRepository {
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
      .map((id) => this.payments.get(id))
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
