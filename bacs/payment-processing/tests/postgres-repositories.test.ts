import { describe, expect, it } from 'vitest';
import type {
  DatabaseCapabilities,
  DatabaseConnection,
  DatabasePort,
  MigrationLock,
} from '@mosaix/ports-database';
import {
  PostgresPaymentRepository,
  PostgresRefundRepository,
  PostgresTransactionLogRepository,
} from '../src/infrastructure/postgres-repositories.js';

interface JournalEntry {
  kind: 'query' | 'execute';
  sql: string;
  params: readonly unknown[];
  viaTx: boolean;
}

type QueryHandler = (sql: string, params: readonly unknown[]) => Record<string, unknown>[];
type ExecuteHandler = (sql: string, params: readonly unknown[]) => number;

/**
 * Recording fake DatabasePort.
 * `transaction(fn)` runs `fn` with a connection object that journals into
 * the same log with `viaTx: true`, so tests can prove same-connection
 * behaviour (set_config -> UPDATE -> SELECT re-read).
 */
class FakeDatabasePort implements DatabasePort {
  readonly capabilities: DatabaseCapabilities = {
    dialect: 'postgres',
    transactions: true,
    lock: { distributed: true, processSafe: true, runtimeSafe: true },
  };

  journal: JournalEntry[] = [];
  transactionCalls = 0;
  queryHandler: QueryHandler = () => [];
  executeHandler: ExecuteHandler = () => 1;

  async query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<T[]> {
    this.journal.push({ kind: 'query', sql, params: params ?? [], viaTx: false });
    return this.queryHandler(sql, params ?? []) as unknown as T[];
  }

  async execute(sql: string, params?: readonly unknown[]): Promise<number> {
    this.journal.push({ kind: 'execute', sql, params: params ?? [], viaTx: false });
    return this.executeHandler(sql, params ?? []);
  }

  async transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>): Promise<T> {
    this.transactionCalls += 1;
    const tx: DatabaseConnection = {
      query: async <U = Record<string, unknown>>(
        sql: string,
        params?: readonly unknown[]
      ): Promise<U[]> => {
        this.journal.push({ kind: 'query', sql, params: params ?? [], viaTx: true });
        return this.queryHandler(sql, params ?? []) as unknown as U[];
      },
      execute: async (sql: string, params?: readonly unknown[]): Promise<number> => {
        this.journal.push({ kind: 'execute', sql, params: params ?? [], viaTx: true });
        return this.executeHandler(sql, params ?? []);
      },
    };
    return fn(tx);
  }

  async acquireMigrationLock(): Promise<MigrationLock> {
    return { release: async () => undefined };
  }
}

function paymentRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'pay-1',
    tenant_id: 'tenant-1',
    order_id: 'order-1',
    amount: 42.5,
    currency: 'EUR',
    status: 'received',
    payment_method: 'card',
    idempotency_key: 'idem-1',
    metadata: {},
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function refundRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ref-1',
    tenant_id: 'tenant-1',
    order_id: 'order-1',
    payment_id: 'pay-1',
    amount: 10,
    currency: 'EUR',
    status: 'pending',
    reason: 'customer_request',
    idempotency_key: 'idem-ref-1',
    metadata: {},
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    processed_at: null,
    ...overrides,
  };
}

function transactionRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'txn-1',
    type: 'receipt',
    tenant_id: 'tenant-1',
    payment_id: 'pay-1',
    refund_id: null,
    order_id: 'order-1',
    amount: 42.5,
    currency: 'EUR',
    status: 'received',
    idempotency_key: 'idem-1',
    metadata: {},
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Handler returning rows for real SELECTs, [] for the set_config probe. */
function selectHandler(rows: Record<string, unknown>[]): QueryHandler {
  return (sql) => (sql.includes('set_config') ? [] : rows);
}

describe('PostgresPaymentRepository', () => {
  it('findById (useRls=true): set_config in transaction before schema-qualified SELECT, no tenant_id filter', async () => {
    const fake = new FakeDatabasePort();
    fake.queryHandler = selectHandler([paymentRow()]);
    const repo = new PostgresPaymentRepository(fake, true);

    const result = await repo.findById('pay-1', 'tenant-1');

    expect(result).toEqual({
      id: 'pay-1',
      tenantId: 'tenant-1',
      orderId: 'order-1',
      amount: 42.5,
      currency: 'EUR',
      status: 'received',
      paymentMethod: 'card',
      idempotencyKey: 'idem-1',
      metadata: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(fake.transactionCalls).toBe(1);
    expect(fake.journal).toHaveLength(2);

    const [setConfig, select] = fake.journal;
    expect(setConfig?.kind).toBe('query');
    expect(setConfig?.sql).toContain(`set_config('app.current_tenant_id', $1, true)`);
    expect(setConfig?.params).toEqual(['tenant-1']);
    expect(setConfig?.viaTx).toBe(true);

    expect(select?.kind).toBe('query');
    expect(select?.sql).toContain('"payment_processing"."payments"');
    expect(select?.sql).toContain('"id"');
    expect(select?.sql).not.toContain('"tenant_id" =');
    expect(select?.params).toEqual(['pay-1']);
    expect(select?.viaTx).toBe(true);
  });

  it('findById (useRls=false): no set_config, no transaction, tenant_id filter with param', async () => {
    const fake = new FakeDatabasePort();
    fake.queryHandler = selectHandler([paymentRow()]);
    const repo = new PostgresPaymentRepository(fake, false);

    const result = await repo.findById('pay-1', 'tenant-1');

    expect(result?.id).toBe('pay-1');
    expect(fake.transactionCalls).toBe(0);
    expect(fake.journal.some((e) => e.sql.includes('set_config'))).toBe(false);
    expect(fake.journal).toHaveLength(1);

    const select = fake.journal[0];
    expect(select?.sql).toContain('"tenant_id" =');
    expect(select?.params).toEqual(['pay-1', 'tenant-1']);
    expect(select?.viaTx).toBe(false);
  });

  it('findByOrderId: ORDER BY "created_at" DESC and mapped rows in order', async () => {
    const fake = new FakeDatabasePort();
    fake.queryHandler = selectHandler([
      paymentRow({ id: 'pay-2' }),
      paymentRow({ id: 'pay-1' }),
    ]);
    const repo = new PostgresPaymentRepository(fake, true);

    const results = await repo.findByOrderId('order-1', 'tenant-1');

    expect(results.map((p) => p.id)).toEqual(['pay-2', 'pay-1']);
    const select = fake.journal.find((e) => e.sql.includes('SELECT') && !e.sql.includes('set_config'));
    expect(select?.sql).toContain('ORDER BY "created_at" DESC');
    expect(select?.sql).toContain('"order_id" =');
    expect(select?.params).toEqual(['order-1']);
  });

  it('create: returns mapping of the locally built record (pay- prefix, status received), execute with record params', async () => {
    const fake = new FakeDatabasePort();
    fake.executeHandler = () => 1;
    const repo = new PostgresPaymentRepository(fake, true);

    const result = await repo.create(
      {
        orderId: 'order-9',
        amount: 99,
        currency: 'USD',
        paymentMethod: 'card',
        idempotencyKey: 'idem-9',
      },
      'tenant-1'
    );

    expect(result.id).toMatch(/^pay-/);
    expect(result.status).toBe('received');
    expect(result.tenantId).toBe('tenant-1');
    expect(result.orderId).toBe('order-9');
    expect(result.amount).toBe(99);
    expect(result.currency).toBe('USD');
    expect(result.paymentMethod).toBe('card');
    expect(result.idempotencyKey).toBe('idem-9');
    expect(result.metadata).toEqual({});

    const insert = fake.journal.find((e) => e.kind === 'execute');
    expect(insert?.sql).toContain('INSERT INTO "payment_processing"."payments"');
    // Params follow the record key order: id, tenant_id, order_id, amount, currency, status, ...
    expect(insert?.params[0]).toBe(result.id);
    expect(insert?.params[1]).toBe('tenant-1');
    expect(insert?.params[2]).toBe('order-9');
    expect(insert?.params[3]).toBe(99);
    expect(insert?.params[4]).toBe('USD');
    expect(insert?.params[5]).toBe('received');
    expect(insert?.params[6]).toBe('card');
    expect(insert?.params[7]).toBe('idem-9');
    expect(insert?.params[8]).toEqual({});
  });

  it('update count=0: returns null and performs no re-read', async () => {
    const fake = new FakeDatabasePort();
    fake.executeHandler = () => 0;
    fake.queryHandler = selectHandler([paymentRow()]);
    const repo = new PostgresPaymentRepository(fake, true);

    const result = await repo.update('pay-1', 'tenant-1', { status: 'failed' });

    expect(result).toBeNull();
    // Journal: set_config query + UPDATE execute only — no SELECT re-read.
    expect(fake.journal).toHaveLength(2);
    expect(fake.journal.some((e) => e.sql.includes('SELECT') && !e.sql.includes('set_config'))).toBe(false);

    const update = fake.journal.find((e) => e.kind === 'execute');
    expect(update?.sql).toContain('UPDATE "payment_processing"."payments"');
    // Updates always filter on id + tenant_id, even with RLS.
    expect(update?.sql).toContain('"tenant_id" =');
    expect(update?.params).toContain('pay-1');
    expect(update?.params).toContain('tenant-1');
  });

  it('update count=1: re-reads on the same connection (set_config, UPDATE, SELECT all viaTx)', async () => {
    const fake = new FakeDatabasePort();
    fake.executeHandler = () => 1;
    fake.queryHandler = selectHandler([paymentRow({ status: 'failed' })]);
    const repo = new PostgresPaymentRepository(fake, true);

    const result = await repo.update('pay-1', 'tenant-1', { status: 'failed' });

    expect(result?.id).toBe('pay-1');
    expect(result?.status).toBe('failed');
    expect(fake.transactionCalls).toBe(1);
    expect(fake.journal).toHaveLength(3);
    expect(fake.journal.map((e) => e.kind)).toEqual(['query', 'execute', 'query']);
    expect(fake.journal[0]?.sql).toContain('set_config');
    expect(fake.journal[1]?.sql).toContain('UPDATE');
    expect(fake.journal[2]?.sql).toContain('SELECT');
    expect(fake.journal.every((e) => e.viaTx)).toBe(true);
    // Re-read reuses the same tenant context: no extra set_config, no tenant_id filter (RLS).
    expect(fake.journal.filter((e) => e.sql.includes('set_config'))).toHaveLength(1);
    expect(fake.journal[2]?.sql).not.toContain('"tenant_id" =');
    expect(fake.journal[2]?.params).toEqual(['pay-1']);
  });
});

describe('PostgresRefundRepository', () => {
  it('findByPaymentId: schema-qualified refunds table, payment_id filter, ORDER BY DESC, mapped rows', async () => {
    const fake = new FakeDatabasePort();
    fake.queryHandler = selectHandler([refundRow()]);
    const repo = new PostgresRefundRepository(fake, true);

    const results = await repo.findByPaymentId('pay-1', 'tenant-1');

    expect(results).toHaveLength(1);
    expect(results[0]?.paymentId).toBe('pay-1');
    expect(results[0]?.status).toBe('pending');

    const select = fake.journal.find((e) => e.sql.includes('SELECT') && !e.sql.includes('set_config'));
    expect(select?.sql).toContain('"payment_processing"."refunds"');
    expect(select?.sql).toContain('"payment_id" =');
    expect(select?.sql).toContain('ORDER BY "created_at" DESC');
    expect(select?.sql).not.toContain('"tenant_id" =');
    expect(select?.params).toEqual(['pay-1']);
  });

  it('create: payment_id null param, status pending, ref- prefixed id returned from local record', async () => {
    const fake = new FakeDatabasePort();
    fake.executeHandler = () => 1;
    const repo = new PostgresRefundRepository(fake, false);

    const result = await repo.create(
      { orderId: 'order-1', amount: 5, currency: 'EUR', idempotencyKey: 'idem-ref-9' },
      'tenant-1'
    );

    expect(result.id).toMatch(/^ref-/);
    expect(result.status).toBe('pending');
    expect(result.amount).toBe(5);
    // Preserved quirk: the local record carries payment_id=null, mapped as-is (runtime null).
    expect(result.paymentId).toBeNull();

    const insert = fake.journal.find((e) => e.kind === 'execute');
    expect(insert?.sql).toContain('INSERT INTO "payment_processing"."refunds"');
    // Record order: id, tenant_id, order_id, payment_id(null), amount, currency, status, ...
    expect(insert?.params[3]).toBeNull();
    expect(insert?.params[6]).toBe('pending');
  });
});

describe('PostgresTransactionLogRepository', () => {
  it('create: preserves hand-built return object (txn- prefix, absent payment/refund -> undefined), tenant from entry', async () => {
    const fake = new FakeDatabasePort();
    fake.executeHandler = () => 1;
    const repo = new PostgresTransactionLogRepository(fake, true);

    const result = await repo.create({
      type: 'receipt',
      tenantId: 'tenant-1',
      orderId: 'order-1',
      amount: 42.5,
      currency: 'EUR',
      status: 'received',
      idempotencyKey: 'idem-1',
      metadata: { source: 'test' },
    });

    expect(result.id).toMatch(/^txn-/);
    expect(result.type).toBe('receipt');
    expect(result.tenantId).toBe('tenant-1');
    expect(result.paymentId).toBeUndefined();
    expect(result.refundId).toBeUndefined();
    expect(result.orderId).toBe('order-1');
    expect(result.amount).toBe(42.5);
    expect(typeof result.createdAt).toBe('string');
    expect(result.metadata).toEqual({ source: 'test' });

    // Tenant context bound from entry.tenantId, before the INSERT, in the transaction.
    expect(fake.journal).toHaveLength(2);
    expect(fake.journal[0]?.sql).toContain('set_config');
    expect(fake.journal[0]?.params).toEqual(['tenant-1']);
    expect(fake.journal[0]?.viaTx).toBe(true);

    const insert = fake.journal.find((e) => e.kind === 'execute');
    expect(insert?.sql).toContain('INSERT INTO "payment_processing"."transaction_log"');
    expect(insert?.viaTx).toBe(true);
    // Nulls are bound for absent payment/refund (record built with `|| null`).
    expect(insert?.params).toContain(null);
  });

  it('findByOrderId: ORDER BY DESC and mapped transaction rows', async () => {
    const fake = new FakeDatabasePort();
    fake.queryHandler = selectHandler([transactionRow()]);
    const repo = new PostgresTransactionLogRepository(fake, false);

    const results = await repo.findByOrderId('order-1', 'tenant-1');

    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe('txn-1');
    expect(results[0]?.paymentId).toBe('pay-1');

    const select = fake.journal.find((e) => e.sql.includes('SELECT'));
    expect(select?.sql).toContain('"payment_processing"."transaction_log"');
    expect(select?.sql).toContain('ORDER BY "created_at" DESC');
    expect(select?.sql).toContain('"tenant_id" =');
    expect(select?.params).toEqual(['order-1', 'tenant-1']);
  });
});
