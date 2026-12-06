-- Tenant lead delivery + TDLR early-stage leads.
-- Run once as neondb_owner after 0001_initial_schema_and_rls.sql.
--
-- Security model: municipal_ingest is the trusted internal operations role.
-- It already reads every lead, so letting it manage tenants, memberships,
-- subscriptions and lead assignments does not widen what it can see.
-- municipal_app (customer-facing) remains read-only and RLS-scoped.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM schema_migrations WHERE version = '0001_initial_schema_and_rls'
    ) THEN
        RAISE EXCEPTION 'Apply 0001_initial_schema_and_rls.sql before this migration';
    END IF;
END
$$;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS zip_code TEXT NULL;
CREATE INDEX IF NOT EXISTS ix_projects_zip_code ON projects(zip_code);

ALTER TABLE trade_leads
    ADD COLUMN IF NOT EXISTS lead_stage TEXT NOT NULL DEFAULT 'MISSING_TRADE_PERMIT';
ALTER TABLE trade_leads DROP CONSTRAINT IF EXISTS trade_leads_lead_stage_check;
ALTER TABLE trade_leads ADD CONSTRAINT trade_leads_lead_stage_check
    CHECK (lead_stage IN ('MISSING_TRADE_PERMIT', 'EARLY_TDLR_REGISTRATION'));

CREATE UNIQUE INDEX IF NOT EXISTS ux_tenants_name ON tenants(name);

CREATE TABLE IF NOT EXISTS tenant_subscriptions (
    tenant_id UUID PRIMARY KEY REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    trades TEXT NOT NULL DEFAULT '[]',
    zip_codes TEXT NULL,
    min_priority INTEGER NOT NULL DEFAULT 0 CHECK (min_priority BETWEEN 0 AND 100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON tenant_subscriptions FROM PUBLIC, municipal_app, municipal_ingest;
GRANT SELECT ON tenant_subscriptions TO municipal_app;
GRANT SELECT, INSERT, UPDATE ON tenants, tenant_memberships, tenant_subscriptions
    TO municipal_ingest;
GRANT SELECT, INSERT, DELETE ON tenant_trade_leads TO municipal_ingest;

ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_subscriptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscriptions_member_read ON tenant_subscriptions;
CREATE POLICY subscriptions_member_read ON tenant_subscriptions
    FOR SELECT TO municipal_app
    USING (municipal_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS tenants_ingest_all ON tenants;
CREATE POLICY tenants_ingest_all ON tenants
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS memberships_ingest_all ON tenant_memberships;
CREATE POLICY memberships_ingest_all ON tenant_memberships
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS subscriptions_ingest_all ON tenant_subscriptions;
CREATE POLICY subscriptions_ingest_all ON tenant_subscriptions
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS tenant_leads_ingest_all ON tenant_trade_leads;
CREATE POLICY tenant_leads_ingest_all ON tenant_trade_leads
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);

INSERT INTO schema_migrations(version)
VALUES ('0002_tenant_subscriptions_and_lead_stage')
ON CONFLICT (version) DO NOTHING;

COMMIT;
