/**
 * @mosaix/payments/plugin/infrastructure — PostgreSQL Idempotency Repository
 *
 * Implements the PluginPaymentIdempotencyPort using PostgreSQL with RLS.
 */

import type {
  PluginPaymentIdempotencyPort,
  PluginPaymentOperationType,
  PluginPaymentEntityType,
} from "@mosaix/contracts";
import { QueryBuilder } from "@mosaix/orm";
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
    const compiled = QueryBuilder.table(`${this.schema}.idempotency_keys`, this.db.capabilities.dialect)
      .select("entity_id")
      .where("tenant_id", "=", tenantId)
      .where("operation_type", "=", operationType)
      .where("idempotency_key", "=", key)
      .whereGroup((g) => g.whereNull("expires_at").orWhereExpression("expires_at > NOW()"))
      .limit(1)
      .toSQL();
    const result = await this.db.query<{ entity_id: string }>(compiled.sql, compiled.params);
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
    const compiled = QueryBuilder.table(`${this.schema}.idempotency_keys`, this.db.capabilities.dialect)
      .insert({
        tenant_id: tenantId,
        operation_type: operationType,
        idempotency_key: key,
        entity_id: entityId,
        entity_type: entityType,
        expires_at: expiresAt,
      })
      .onConflict(["tenant_id", "operation_type", "idempotency_key"], [])
      .toSQL();
    await this.db.execute(compiled.sql, compiled.params);
  }

  async getPluginIdempotencyKeys(pluginId: string): Promise<string[]> {
    const compiled = QueryBuilder.table(`${this.schema}.idempotency_keys AS ik`, this.db.capabilities.dialect)
      .distinct()
      .select("ik.idempotency_key")
      .join(`${this.schema}.payments AS p`, "ik.entity_id", "=", "p.payment_id")
      .where("p.plugin_id", "=", pluginId)
      .toSQL();
    const result = await this.db.query<{ idempotency_key: string }>(compiled.sql, compiled.params);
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