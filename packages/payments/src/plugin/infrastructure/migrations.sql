-- Plugin Payments Database Migration
-- Version: 001
-- Description: Creates idempotency keys table with RLS for plugin marketplace payments

-- 1. Schema
CREATE SCHEMA IF NOT EXISTS "plugin_payments";

-- 2. Idempotency Keys Table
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

-- Indexes
CREATE INDEX idx_plugin_idempotency_expires ON "plugin_payments".idempotency_keys (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE INDEX idx_plugin_idempotency_tenant ON "plugin_payments".idempotency_keys (tenant_id);

-- 3. Enable Row Level Security
ALTER TABLE "plugin_payments".idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".idempotency_keys FORCE ROW LEVEL SECURITY;

-- 4. RLS Policy: Tenant Isolation
-- Requires: SET LOCAL app.current_tenant_id = '<orgId:spaceId>' before queries
CREATE POLICY tenant_isolation_policy ON "plugin_payments".idempotency_keys
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- 5. Payments Table (for reference - created by payment provider or separate migration)
-- This table would track plugin payments for reconciliation and payout calculation
CREATE TABLE IF NOT EXISTS "plugin_payments".payments (
  payment_id       TEXT PRIMARY KEY,                    -- ppay_<uuidv7>
  tenant_id        TEXT NOT NULL,
  plugin_id        TEXT NOT NULL,
  publisher_id     TEXT NOT NULL,
  customer_id      TEXT NOT NULL,
  amount_minor     BIGINT NOT NULL CHECK (amount_minor > 0),
  currency         CHAR(3) NOT NULL,
  status           TEXT NOT NULL,                       -- pending | processing | succeeded | failed | canceled | refunded | requires_action
  payment_type     TEXT NOT NULL,                       -- purchase | subscription
  billing_cycle    TEXT,                                -- monthly | yearly (for subscriptions)
  provider_ref     TEXT,
  idempotency_key  TEXT NOT NULL,
  revenue_share    JSONB NOT NULL,                      -- {platform_amount_minor, publisher_amount_minor, platform_percentage, publisher_percentage}
  metadata         JSONB NOT NULL DEFAULT '{}',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at     TIMESTAMPTZ,
  canceled_at      TIMESTAMPTZ,
  refunded_at      TIMESTAMPTZ,
  CONSTRAINT uniq_payment_idempotency UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX idx_plugin_payments_tenant ON "plugin_payments".payments (tenant_id);
CREATE INDEX idx_plugin_payments_plugin ON "plugin_payments".payments (plugin_id);
CREATE INDEX idx_plugin_payments_publisher ON "plugin_payments".payments (publisher_id);
CREATE INDEX idx_plugin_payments_customer ON "plugin_payments".payments (customer_id);
CREATE INDEX idx_plugin_payments_status ON "plugin_payments".payments (status);
CREATE INDEX idx_plugin_payments_created ON "plugin_payments".payments (created_at);

-- RLS on payments
ALTER TABLE "plugin_payments".payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".payments FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON "plugin_payments".payments
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- 6. Refunds Table
CREATE TABLE IF NOT EXISTS "plugin_payments".refunds (
  refund_id              TEXT PRIMARY KEY,                -- pref_<uuidv7>
  tenant_id              TEXT NOT NULL,
  payment_id             TEXT NOT NULL REFERENCES "plugin_payments".payments(payment_id),
  plugin_id              TEXT NOT NULL,
  publisher_id           TEXT NOT NULL,
  customer_id            TEXT NOT NULL,
  amount_minor           BIGINT NOT NULL CHECK (amount_minor > 0),
  currency               CHAR(3) NOT NULL,
  status                 TEXT NOT NULL,                   -- pending | succeeded | failed
  reason                 TEXT NOT NULL,                   -- customer_request | plugin_defective | duplicate_charge | other
  revenue_share_reversal JSONB NOT NULL,                  -- {platform_amount_minor, publisher_amount_minor}
  idempotency_key        TEXT NOT NULL,
  provider_refund_id     TEXT,
  metadata               JSONB NOT NULL DEFAULT '{}',
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at           TIMESTAMPTZ,
  CONSTRAINT uniq_refund_idempotency UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX idx_plugin_refunds_tenant ON "plugin_payments".refunds (tenant_id);
CREATE INDEX idx_plugin_refunds_payment ON "plugin_payments".refunds (payment_id);
CREATE INDEX idx_plugin_refunds_publisher ON "plugin_payments".refunds (publisher_id);

ALTER TABLE "plugin_payments".refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".refunds FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON "plugin_payments".refunds
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- 7. Payouts Table
CREATE TABLE IF NOT EXISTS "plugin_payments".payouts (
  payout_id           TEXT PRIMARY KEY,                   -- ppout_<uuidv7>
  tenant_id           TEXT NOT NULL,
  publisher_id        TEXT NOT NULL,
  plugin_id           TEXT NOT NULL,
  amount_minor        BIGINT NOT NULL CHECK (amount_minor > 0),
  currency            CHAR(3) NOT NULL,
  status              TEXT NOT NULL,                      -- pending | processing | paid | failed | canceled
  source_payment_ids  TEXT[] NOT NULL,                    -- Array of payment_ids included
  revenue_share       JSONB NOT NULL,                     -- {platformPercentage, publisherPercentage}
  provider_payout_id  TEXT,
  destination_type    TEXT NOT NULL,                      -- bank_account | wallet
  destination_details JSONB NOT NULL,
  metadata            JSONB NOT NULL DEFAULT '{}',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at             TIMESTAMPTZ,
  failed_at           TIMESTAMPTZ,
  error_message       TEXT
);

CREATE INDEX idx_plugin_payouts_tenant ON "plugin_payments".payouts (tenant_id);
CREATE INDEX idx_plugin_payouts_publisher ON "plugin_payments".payouts (publisher_id);
CREATE INDEX idx_plugin_payouts_status ON "plugin_payments".payouts (status);
CREATE INDEX idx_plugin_payouts_created ON "plugin_payments".payouts (created_at);

ALTER TABLE "plugin_payments".payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".payouts FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON "plugin_payments".payouts
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- 8. Signing Secrets Table (for HMAC key rotation)
CREATE TABLE IF NOT EXISTS "plugin_payments".signing_secrets (
  key_id        TEXT PRIMARY KEY,
  secret_hash   TEXT NOT NULL,               -- Argon2id hash of base64 secret
  secret_b64    TEXT NOT NULL,               -- Base64 secret (encrypted at rest in production)
  algorithm     TEXT NOT NULL DEFAULT 'SHA-256',
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at    TIMESTAMPTZ,
  rotated_at    TIMESTAMPTZ,
  rotated_by    TEXT
);

CREATE INDEX idx_plugin_signing_secrets_active ON "plugin_payments".signing_secrets (active) WHERE active = true;

ALTER TABLE "plugin_payments".signing_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".signing_secrets FORCE ROW LEVEL SECURITY;

-- Signing secrets are global (not tenant-scoped), but access controlled via RLS on a system tenant
-- For simplicity, allow all authenticated tenants to read active secrets
CREATE POLICY tenant_isolation_policy ON "plugin_payments".signing_secrets
  USING (active = true OR tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (false); -- No writes via RLS; managed by admin

-- 9. Security Audit Log Table
CREATE TABLE IF NOT EXISTS "plugin_payments".security_audit_log (
  audit_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id        TEXT NOT NULL,
  tenant_id         TEXT NOT NULL,
  plugin_id         TEXT NOT NULL,
  publisher_id      TEXT NOT NULL,
  signature_valid   BOOLEAN NOT NULL,
  tls_valid         BOOLEAN NOT NULL,
  timestamp_valid   BOOLEAN NOT NULL,
  idempotency_key_present BOOLEAN NOT NULL,
  key_id_used       TEXT,
  errors            TEXT[] NOT NULL DEFAULT '{}',
  warnings          TEXT[] NOT NULL DEFAULT '{}',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_plugin_security_audit_tenant ON "plugin_payments".security_audit_log (tenant_id);
CREATE INDEX idx_plugin_security_audit_plugin ON "plugin_payments".security_audit_log (plugin_id);
CREATE INDEX idx_plugin_security_audit_created ON "plugin_payments".security_audit_log (created_at);

ALTER TABLE "plugin_payments".security_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plugin_payments".security_audit_log FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON "plugin_payments".security_audit_log
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- 10. Function: Clean expired idempotency keys
CREATE OR REPLACE FUNCTION "plugin_payments".cleanup_expired_idempotency_keys()
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM "plugin_payments".idempotency_keys
  WHERE expires_at IS NOT NULL AND expires_at < NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

-- 11. Function: Get revenue share for a publisher (for reconciliation)
CREATE OR REPLACE FUNCTION "plugin_payments".get_publisher_revenue(
  p_publisher_id TEXT,
  p_start_date TIMESTAMPTZ,
  p_end_date TIMESTAMPTZ
) RETURNS TABLE (
  publisher_id TEXT,
  total_amount_minor BIGINT,
  platform_amount_minor BIGINT,
  publisher_amount_minor BIGINT,
  payment_count BIGINT
) LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  SELECT
    p.publisher_id,
    SUM(p.amount_minor) AS total_amount_minor,
    SUM((p.revenue_share->>'platform_amount_minor')::BIGINT) AS platform_amount_minor,
    SUM((p.revenue_share->>'publisher_amount_minor')::BIGINT) AS publisher_amount_minor,
    COUNT(*) AS payment_count
  FROM "plugin_payments".payments p
  WHERE p.publisher_id = p_publisher_id
    AND p.status = 'succeeded'
    AND p.created_at >= p_start_date
    AND p.created_at < p_end_date
  GROUP BY p.publisher_id;
END;
$$;

-- 12. Grant permissions (adjust roles as per your setup)
-- GRANT USAGE ON SCHEMA "plugin_payments" TO mosaix_app;
-- GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA "plugin_payments" TO mosaix_app;
-- GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "plugin_payments" TO mosaix_app;

-- End of migration