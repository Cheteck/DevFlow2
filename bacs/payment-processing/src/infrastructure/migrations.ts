/**
 * Payment Processing Database Migrations
 * Creates tables with tenant isolation (RLS) for PostgreSQL
 */

import type { DatabasePort } from '@mosaix/ports-database';
import { PostgresRlsManager } from '@mosaix/database';

export const paymentProcessingMigrations = [
  {
    version: '001',
    name: 'create_payment_processing_schema_and_rls',
    up: async (db: DatabasePort): Promise<void> => {
      // Create schema
      await db.execute('CREATE SCHEMA IF NOT EXISTS "payment_processing";');
      
      // Enable RLS on schema tables
      const rls = new PostgresRlsManager();
      const tables = ['payments', 'refunds', 'transaction_log'];
      
      for (const table of tables) {
        await rls.enableRls(db, 'payment_processing', table, true); // FORCE RLS
        await rls.applyTenantIsolationPolicy(
          db,
          'payment_processing',
          table,
          'tenant_isolation_policy',
          'tenant_id',
          'app.current_tenant_id'
        );
      }
    },
  },
  {
    version: '002',
    name: 'create_payments_table',
    up: async (db: DatabasePort): Promise<void> => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS "payment_processing"."payments" (
          id              TEXT PRIMARY KEY,
          tenant_id       TEXT NOT NULL,
          order_id        TEXT NOT NULL,
          amount          BIGINT NOT NULL,
          currency        CHAR(3) NOT NULL,
          status          TEXT NOT NULL,
          payment_method  TEXT,
          idempotency_key TEXT NOT NULL,
          metadata        JSONB NOT NULL DEFAULT '{}',
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT chk_payment_amount_positive CHECK (amount > 0)
        );
        
        CREATE INDEX IF NOT EXISTS idx_payments_tenant_order 
          ON "payment_processing"."payments" (tenant_id, order_id);
        CREATE INDEX IF NOT EXISTS idx_payments_idempotency 
          ON "payment_processing"."payments" (tenant_id, idempotency_key);
        CREATE INDEX IF NOT EXISTS idx_payments_created 
          ON "payment_processing"."payments" (created_at DESC);
      `);
    },
  },
  {
    version: '003',
    name: 'create_refunds_table',
    up: async (db: DatabasePort): Promise<void> => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS "payment_processing"."refunds" (
          id              TEXT PRIMARY KEY,
          tenant_id       TEXT NOT NULL,
          order_id        TEXT NOT NULL,
          payment_id      TEXT REFERENCES "payment_processing"."payments"(id),
          amount          BIGINT NOT NULL,
          currency        CHAR(3) NOT NULL,
          status          TEXT NOT NULL,
          reason          TEXT,
          idempotency_key TEXT NOT NULL,
          metadata        JSONB NOT NULL DEFAULT '{}',
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          processed_at    TIMESTAMPTZ,
          CONSTRAINT chk_refund_amount_positive CHECK (amount > 0)
        );
        
        CREATE INDEX IF NOT EXISTS idx_refunds_tenant_order 
          ON "payment_processing"."refunds" (tenant_id, order_id);
        CREATE INDEX IF NOT EXISTS idx_refunds_tenant_payment 
          ON "payment_processing"."refunds" (tenant_id, payment_id);
        CREATE INDEX IF NOT EXISTS idx_refunds_idempotency 
          ON "payment_processing"."refunds" (tenant_id, idempotency_key);
        CREATE INDEX IF NOT EXISTS idx_refunds_created 
          ON "payment_processing"."refunds" (created_at DESC);
      `);
    },
  },
  {
    version: '004',
    name: 'create_transaction_log_table',
    up: async (db: DatabasePort): Promise<void> => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS "payment_processing"."transaction_log" (
          id              TEXT PRIMARY KEY,
          type            TEXT NOT NULL CHECK (type IN ('receipt', 'refund')),
          tenant_id       TEXT NOT NULL,
          payment_id      TEXT REFERENCES "payment_processing"."payments"(id),
          refund_id       TEXT REFERENCES "payment_processing"."refunds"(id),
          order_id        TEXT NOT NULL,
          amount          BIGINT NOT NULL,
          currency        CHAR(3) NOT NULL,
          status          TEXT NOT NULL,
          idempotency_key TEXT NOT NULL,
          metadata        JSONB NOT NULL DEFAULT '{}',
          created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT chk_txn_amount_positive CHECK (amount > 0)
        );
        
        CREATE INDEX IF NOT EXISTS idx_txn_tenant_order 
          ON "payment_processing"."transaction_log" (tenant_id, order_id);
        CREATE INDEX IF NOT EXISTS idx_txn_tenant_payment 
          ON "payment_processing"."transaction_log" (tenant_id, payment_id);
        CREATE INDEX IF NOT EXISTS idx_txn_tenant_refund 
          ON "payment_processing"."transaction_log" (tenant_id, refund_id);
        CREATE INDEX IF NOT EXISTS idx_txn_created 
          ON "payment_processing"."transaction_log" (created_at DESC);
      `);
    },
  },
];

export async function registerPaymentProcessingMigrations(db: DatabasePort): Promise<void> {
  for (const migration of paymentProcessingMigrations) {
    await migration.up(db);
  }
}