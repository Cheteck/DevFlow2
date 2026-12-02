/**
 * @mosaix/payments/plugin/infrastructure — PostgreSQL Idempotency Repository
 *
 * Implements the PluginPaymentIdempotencyPort using PostgreSQL with RLS.
 */

import type {
  PluginPaymentIdempotencyPort,
  PluginPaymentOperationType,
  PluginPaymentEntityType,
  PluginIdempotencyRecord,
} from "@mosaix/contracts";
import type { DatabasePort } from "@mosaix/ports-database";

export class PostgresPluginIdempotencyRepository implements PluginPaymentIdempotencyPort {
  private readonly db: DatabasePort;
  private readonly schema = "plugin_payments";

  constructor(db: DatabasePort) {
    this.db = db;
  }

  async checkIdempotencyKey(
    tenantId: string,
    operationType: PluginPaymentOperationType,
    key: string
  ): Promise<string | null> {
    const result = await this.db.query<{ entity_id: string }>(
      `SELECT entity_id FROM "${this.schema}".idempotency_keys
       WHERE tenant_id = $1 AND operation_type = $2 AND idempotency_key = $3
       AND (expires_at IS NULL OR expires_at > NOW())
       LIMIT 1`,
      [tenantId, operationType, key]
    );
    return result[0]?.entity_id ?? null;
  }

  async storeIdempotencyKey(
    tenantId: string,
    operationType: PluginPaymentOperationType,
    key: string,
    entityId: string,
    entityType: PluginPaymentEntityType
  ): Promise<void> {
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
    await this.db.execute(
      `INSERT INTO "${this.schema}".idempotency_keys
       (tenant_id, operation_type, idempotency_key, entity_id, entity_type, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tenant_id, operation_type, idempotency_key) DO NOTHING`,
      [tenantId, operationType, key, entityId, entityType, expiresAt]
    );
  }

  async getPluginIdempotencyKeys(pluginId: string): Promise<string[]> {
    const result = await this.db.query<{ idempotency_key: string }>(
      `SELECT DISTINCT ik.idempotency_key
       FROM "${this.schema}".idempotency_keys ik
       JOIN "${this.schema}".payments p ON ik.entity_id = p.payment_id
       WHERE p.plugin_id = $1`,
      [pluginId]
    );
    return (result as unknown as { idempotency_key: string }[]).map((r: { idempotency_key: string }) => r.idempotency_key);
  }
}

/**
 * SQL Migration for creating the idempotency keys table.
 * Run via @mosaix/migrations package.
 */
export const PLUGIN_IDEMPOTENCY_MIGRATION = `
-- Plugin Payments Idempotency Keys Table
CREATE SCHEMA IF NOT EXISTS "plugin_payments";

CREATE TABLE "plugin_payments".idempotency_keys (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       TEXT NOT NULL,
  operation_type  TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  entity_id       TEXT NOT NULL,
  entity_type     TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL,
  CONSTRAINT uniq_plugin_idempotency_key UNIQUE (tenant_id, operation_type, idempotency_key)
);

CREATE INDEX idx_plugin_idempotency_expires ON "plugin_payments".idempotency_keys (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE INDEX idx_plugin_idempotency_tenant ON "plugin_payments".idempotency_keys (tenant_id);

-- Enable RLS
ALTER TABLE "plugin_payments".idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".idempotency_keys FORCE ROW LEVEL SECURITY;

-- Policy: tenant_id = current_setting('app.current_tenant_id', true)
CREATE POLICY tenant_isolation_policy ON "plugin_payments".idempotency_keys
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));
`;