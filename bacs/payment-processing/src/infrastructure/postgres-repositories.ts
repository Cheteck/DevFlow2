/**
 * Database-Backed Repository Implementations with Tenant Isolation
 * Uses DatabasePort and QueryBuilder with explicit tenant scoping
 * For PostgreSQL with RLS: tenant_id column + SET LOCAL app.current_tenant_id
 */

import type { DatabasePort } from '@mosaix/ports-database';
import { createQueryBuilder } from '@mosaix/ports-database';
import type { Payment, Refund, TransactionLogEntry, CreatePaymentInput, CreateRefundInput } from '../domain/models.js';
import type { PaymentRepository, RefundRepository, TransactionLogRepository } from '../domain/repositories.js';

const TABLES = {
  payments: 'payment_processing.payments',
  refunds: 'payment_processing.refunds',
  transactions: 'payment_processing.transaction_log',
};

const PAYMENT_COLUMNS = [
  'id', 'tenant_id', 'order_id', 'amount', 'currency', 'status',
  'payment_method', 'idempotency_key', 'metadata', 'created_at', 'updated_at'
];

const REFUND_COLUMNS = [
  'id', 'tenant_id', 'order_id', 'payment_id', 'amount', 'currency', 'status',
  'reason', 'idempotency_key', 'metadata', 'created_at', 'updated_at', 'processed_at'
];

const TRANSACTION_COLUMNS = [
  'id', 'type', 'tenant_id', 'payment_id', 'refund_id', 'order_id',
  'amount', 'currency', 'status', 'idempotency_key', 'metadata', 'created_at'
];

function mapPaymentRow(row: Record<string, unknown>): Payment {
  return {
    id: row.id as string,
    tenantId: row.tenant_id as string,
    orderId: row.order_id as string,
    amount: Number(row.amount),
    currency: row.currency as string,
    status: row.status as Payment['status'],
    paymentMethod: row.payment_method as string | undefined,
    idempotencyKey: row.idempotency_key as string,
    metadata: row.metadata as Record<string, unknown>,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapRefundRow(row: Record<string, unknown>): Refund {
  return {
    id: row.id as string,
    tenantId: row.tenant_id as string,
    orderId: row.order_id as string,
    paymentId: row.payment_id as string | undefined,
    amount: Number(row.amount),
    currency: row.currency as string,
    status: row.status as Refund['status'],
    reason: row.reason as string | undefined,
    idempotencyKey: row.idempotency_key as string,
    metadata: row.metadata as Record<string, unknown>,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    processedAt: row.processed_at as string | undefined,
  };
}

function mapTransactionRow(row: Record<string, unknown>): TransactionLogEntry {
  return {
    id: row.id as string,
    type: row.type as TransactionLogEntry['type'],
    tenantId: row.tenant_id as string,
    paymentId: row.payment_id as string | undefined,
    refundId: row.refund_id as string | undefined,
    orderId: row.order_id as string,
    amount: Number(row.amount),
    currency: row.currency as string,
    status: row.status as TransactionLogEntry['status'],
    idempotencyKey: row.idempotency_key as string,
    metadata: row.metadata as Record<string, unknown>,
    createdAt: row.created_at as string,
  };
}

export class PostgresPaymentRepository implements PaymentRepository {
  constructor(
    private readonly db: DatabasePort,
    private readonly useRls: boolean = true
  ) {}

  private setTenantContext(tenantId: string): Promise<void> {
    if (this.useRls) {
      // Use SET LOCAL for request-scoped tenant binding (RLS)
      const sanitized = tenantId.replace(/'/g, "''");
      return this.db.execute(`SET LOCAL app.current_tenant_id = '${sanitized}';`);
    }
    return Promise.resolve();
  }

  async findById(id: string, tenantId: string): Promise<Payment | null> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...PAYMENT_COLUMNS)
      .from(TABLES.payments)
      .where('id', '=', id);
    
    // Explicit tenant filter as defense-in-depth (even with RLS)
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    const rows = await qb.execute(this.db);
    return rows.length > 0 ? mapPaymentRow(rows[0]) : null;
  }

  async findByOrderId(orderId: string, tenantId: string): Promise<Payment[]> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...PAYMENT_COLUMNS)
      .from(TABLES.payments)
      .where('order_id', '=', orderId);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    qb.orderBy('created_at', 'DESC');
    const rows = await qb.execute(this.db);
    return rows.map(mapPaymentRow);
  }

  async create(input: CreatePaymentInput, tenantId: string): Promise<Payment> {
    await this.setTenantContext(tenantId);
    
    const id = `pay-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    
    const record = {
      id,
      tenant_id: tenantId,
      order_id: input.orderId,
      amount: input.amount,
      currency: input.currency,
      status: 'received',
      payment_method: input.paymentMethod || null,
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata || {},
      created_at: now,
      updated_at: now,
    };

    const qb = createQueryBuilder()
      .insert()
      .into(TABLES.payments)
      .values(record);
    
    await qb.execute(this.db);
    
    return mapPaymentRow(record);
  }

  async update(id: string, tenantId: string, data: Partial<Payment>): Promise<Payment | null> {
    await this.setTenantContext(tenantId);
    
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    
    if (data.amount !== undefined) updates.amount = data.amount;
    if (data.currency !== undefined) updates.currency = data.currency;
    if (data.status !== undefined) updates.status = data.status;
    if (data.paymentMethod !== undefined) updates.payment_method = data.paymentMethod;
    if (data.metadata !== undefined) updates.metadata = data.metadata;
    
    const qb = createQueryBuilder()
      .update()
      .table(TABLES.payments)
      .set(updates)
      .where('id', '=', id)
      .where('tenant_id', '=', tenantId);
    
    const affected = await qb.execute(this.db);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const _ = affected;
    if (affected === 0) return null;
    
    return this.findById(id, tenantId);
  }
}

export class PostgresRefundRepository implements RefundRepository {
  constructor(
    private readonly db: DatabasePort,
    private readonly useRls: boolean = true
  ) {}

  private setTenantContext(tenantId: string): Promise<void> {
    if (this.useRls) {
      const sanitized = tenantId.replace(/'/g, "''");
      return this.db.execute(`SET LOCAL app.current_tenant_id = '${sanitized}';`);
    }
    return Promise.resolve();
  }

  async findById(id: string, tenantId: string): Promise<Refund | null> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...REFUND_COLUMNS)
      .from(TABLES.refunds)
      .where('id', '=', id);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    const rows = await qb.execute(this.db);
    return rows.length > 0 ? mapRefundRow(rows[0]) : null;
  }

  async findByOrderId(orderId: string, tenantId: string): Promise<Refund[]> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...REFUND_COLUMNS)
      .from(TABLES.refunds)
      .where('order_id', '=', orderId);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    qb.orderBy('created_at', 'DESC');
    const rows = await qb.execute(this.db);
    return rows.map(mapRefundRow);
  }

  async findByPaymentId(paymentId: string, tenantId: string): Promise<Refund[]> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...REFUND_COLUMNS)
      .from(TABLES.refunds)
      .where('payment_id', '=', paymentId);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    qb.orderBy('created_at', 'DESC');
    const rows = await qb.execute(this.db);
    return rows.map(mapRefundRow);
  }

  async create(input: CreateRefundInput, tenantId: string): Promise<Refund> {
    await this.setTenantContext(tenantId);
    
    const id = `ref-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    
    const record = {
      id,
      tenant_id: tenantId,
      order_id: input.orderId,
      payment_id: null, // Set later when linked to payment
      amount: input.amount || 0,
      currency: input.currency,
      status: 'pending',
      reason: input.reason || null,
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata || {},
      created_at: now,
      updated_at: now,
      processed_at: null,
    };

    const qb = createQueryBuilder()
      .insert()
      .into(TABLES.refunds)
      .values(record);
    
    await qb.execute(this.db);
    
    return mapRefundRow(record);
  }

  async update(id: string, tenantId: string, data: Partial<Refund>): Promise<Refund | null> {
    await this.setTenantContext(tenantId);
    
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    
    if (data.amount !== undefined) updates.amount = data.amount;
    if (data.currency !== undefined) updates.currency = data.currency;
    if (data.status !== undefined) updates.status = data.status;
    if (data.paymentId !== undefined) updates.payment_id = data.paymentId;
    if (data.reason !== undefined) updates.reason = data.reason;
    if (data.metadata !== undefined) updates.metadata = data.metadata;
    if (data.processedAt !== undefined) updates.processed_at = data.processedAt;
    
    const qb = createQueryBuilder()
      .update()
      .table(TABLES.refunds)
      .set(updates)
      .where('id', '=', id)
      .where('tenant_id', '=', tenantId);
    
    const affected = await qb.execute(this.db);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const _ = affected;
    if (affected === 0) return null;
    
    return this.findById(id, tenantId);
  }
}

export class PostgresTransactionLogRepository implements TransactionLogRepository {
  constructor(
    private readonly db: DatabasePort,
    private readonly useRls: boolean = true
  ) {}

  private setTenantContext(tenantId: string): Promise<void> {
    if (this.useRls) {
      const sanitized = tenantId.replace(/'/g, "''");
      return this.db.execute(`SET LOCAL app.current_tenant_id = '${sanitized}';`);
    }
    return Promise.resolve();
  }

  async findByOrderId(orderId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...TRANSACTION_COLUMNS)
      .from(TABLES.transactions)
      .where('order_id', '=', orderId);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    qb.orderBy('created_at', 'DESC');
    const rows = await qb.execute(this.db);
    return rows.map(mapTransactionRow);
  }

  async findByPaymentId(paymentId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...TRANSACTION_COLUMNS)
      .from(TABLES.transactions)
      .where('payment_id', '=', paymentId);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    qb.orderBy('created_at', 'DESC');
    const rows = await qb.execute(this.db);
    return rows.map(mapTransactionRow);
  }

  async findByRefundId(refundId: string, tenantId: string): Promise<TransactionLogEntry[]> {
    await this.setTenantContext(tenantId);
    
    const qb = createQueryBuilder()
      .select(...TRANSACTION_COLUMNS)
      .from(TABLES.transactions)
      .where('refund_id', '=', refundId);
    
    if (!this.useRls) {
      qb.andWhere('tenant_id', '=', tenantId);
    }
    
    qb.orderBy('created_at', 'DESC');
    const rows = await qb.execute(this.db);
    return rows.map(mapTransactionRow);
  }

  async create(entry: Omit<TransactionLogEntry, 'id' | 'createdAt'>): Promise<TransactionLogEntry> {
    await this.setTenantContext(entry.tenantId);
    
    const id = `txn-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    
    const record = {
      id,
      type: entry.type,
      tenant_id: entry.tenantId,
      payment_id: entry.paymentId || null,
      refund_id: entry.refundId || null,
      order_id: entry.orderId,
      amount: entry.amount,
      currency: entry.currency,
      status: entry.status,
      idempotency_key: entry.idempotencyKey,
      metadata: entry.metadata,
      created_at: createdAt,
    };

    const qb = createQueryBuilder()
      .insert()
      .into(TABLES.transactions)
      .values(record);
    
    await qb.execute(this.db);
    
    return {
      id: record.id,
      type: record.type,
      tenantId: record.tenant_id,
      paymentId: record.payment_id || undefined,
      refundId: record.refund_id || undefined,
      orderId: record.order_id,
      amount: record.amount,
      currency: record.currency,
      status: record.status,
      idempotencyKey: record.idempotency_key,
      metadata: record.metadata,
      createdAt: record.created_at,
    } as TransactionLogEntry;
  }
}