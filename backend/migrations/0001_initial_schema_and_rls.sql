BEGIN;

DO $$
DECLARE
    app_role pg_roles%ROWTYPE;
    ingest_role pg_roles%ROWTYPE;
BEGIN
    SELECT * INTO app_role FROM pg_roles WHERE rolname = 'municipal_app';
    SELECT * INTO ingest_role FROM pg_roles WHERE rolname = 'municipal_ingest';

    IF app_role.rolname IS NULL OR ingest_role.rolname IS NULL THEN
        RAISE EXCEPTION
            'Create Neon login roles municipal_app and municipal_ingest before applying this migration';
    END IF;

    IF app_role.rolsuper OR app_role.rolbypassrls OR app_role.rolcreatedb
       OR app_role.rolcreaterole OR app_role.rolreplication
       OR ingest_role.rolsuper OR ingest_role.rolbypassrls OR ingest_role.rolcreatedb
       OR ingest_role.rolcreaterole OR ingest_role.rolreplication
       OR pg_has_role(app_role.oid, 'neon_superuser', 'MEMBER')
       OR pg_has_role(ingest_role.oid, 'neon_superuser', 'MEMBER') THEN
        RAISE EXCEPTION
            'Create municipal_app and municipal_ingest as least-privilege roles with the Neon CLI; the migration cannot change role attributes or neon_superuser membership';
    END IF;
END
$$;

REVOKE ALL ON SCHEMA public FROM municipal_app, municipal_ingest;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM municipal_app, municipal_ingest;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM municipal_app, municipal_ingest;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
    REVOKE ALL ON TABLES FROM municipal_app, municipal_ingest;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
    REVOKE ALL ON SEQUENCES FROM municipal_app, municipal_ingest;

GRANT municipal_app TO neondb_owner;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenants (
    tenant_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_memberships (
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    external_user_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, external_user_id)
);

CREATE TABLE IF NOT EXISTS projects (
    project_id TEXT PRIMARY KEY,
    canonical_address TEXT NOT NULL,
    normalized_address_key TEXT NOT NULL,
    jurisdiction TEXT NOT NULL,
    metro_quadrant TEXT NULL,
    latest_valuation_usd DOUBLE PRECISION NULL,
    latest_area_sqft DOUBLE PRECISION NULL,
    contractor_raw TEXT NULL,
    building_permit_filed_date TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS permits_and_filings (
    filing_id TEXT PRIMARY KEY,
    project_id TEXT NULL REFERENCES projects(project_id) ON DELETE SET NULL,
    source TEXT NOT NULL,
    external_permit_number TEXT NOT NULL,
    permit_type_raw TEXT NOT NULL,
    trade TEXT NULL,
    is_building_permit BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NULL,
    filed_date TIMESTAMPTZ NULL,
    raw_street_address TEXT NOT NULL,
    normalized_address_key TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'TX',
    zip_code TEXT NULL,
    valuation_usd DOUBLE PRECISION NULL,
    area_sqft DOUBLE PRECISION NULL,
    contractor_raw TEXT NULL,
    work_description TEXT NULL,
    source_url TEXT NOT NULL,
    ingested_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS trade_leads (
    lead_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(project_id),
    trade TEXT NOT NULL,
    priority_score INTEGER NOT NULL CHECK (priority_score BETWEEN 1 AND 100),
    missing_permit_types TEXT NOT NULL DEFAULT '',
    days_since_building_permit INTEGER NULL,
    estimated_scope_summary TEXT NOT NULL DEFAULT '',
    source_filing_ids TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS tenant_trade_leads (
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    lead_id TEXT NOT NULL REFERENCES trade_leads(lead_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, lead_id)
);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM municipal_app, municipal_ingest;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM municipal_app, municipal_ingest;

CREATE INDEX IF NOT EXISTS ix_projects_normalized_address_key
    ON projects(normalized_address_key);
CREATE INDEX IF NOT EXISTS ix_projects_jurisdiction ON projects(jurisdiction);
CREATE INDEX IF NOT EXISTS ix_projects_metro_quadrant ON projects(metro_quadrant);
CREATE INDEX IF NOT EXISTS ix_permits_and_filings_project_id ON permits_and_filings(project_id);
CREATE INDEX IF NOT EXISTS ix_permits_and_filings_source ON permits_and_filings(source);
CREATE INDEX IF NOT EXISTS ix_permits_and_filings_trade ON permits_and_filings(trade);
CREATE INDEX IF NOT EXISTS ix_permits_and_filings_filed_date ON permits_and_filings(filed_date);
CREATE INDEX IF NOT EXISTS ix_permits_and_filings_normalized_address_key
    ON permits_and_filings(normalized_address_key);
CREATE INDEX IF NOT EXISTS ix_permits_and_filings_zip_code ON permits_and_filings(zip_code);
CREATE INDEX IF NOT EXISTS ix_trade_leads_project_id ON trade_leads(project_id);
CREATE INDEX IF NOT EXISTS ix_trade_leads_trade ON trade_leads(trade);
CREATE INDEX IF NOT EXISTS ix_trade_leads_is_active ON trade_leads(is_active);
CREATE INDEX IF NOT EXISTS ix_trade_leads_active_trade ON trade_leads(is_active, trade);
CREATE INDEX IF NOT EXISTS ix_tenant_trade_leads_lead_id ON tenant_trade_leads(lead_id);

CREATE OR REPLACE FUNCTION municipal_current_user_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
    SELECT NULLIF(current_setting('app.current_user_id', TRUE), '')
$$;

CREATE OR REPLACE FUNCTION municipal_is_tenant_member(target_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.tenant_memberships AS membership
        WHERE membership.tenant_id = target_tenant_id
          AND membership.external_user_id = public.municipal_current_user_id()
    )
$$;

REVOKE ALL ON FUNCTION municipal_current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION municipal_is_tenant_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_current_user_id() TO municipal_app;
GRANT EXECUTE ON FUNCTION municipal_is_tenant_member(UUID) TO municipal_app;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO municipal_app, municipal_ingest;

GRANT SELECT ON tenants, tenant_memberships, tenant_trade_leads,
    projects, permits_and_filings, trade_leads TO municipal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON projects, permits_and_filings, trade_leads
    TO municipal_ingest;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
ALTER TABLE permits_and_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE permits_and_filings FORCE ROW LEVEL SECURITY;
ALTER TABLE trade_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_leads FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_trade_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_trade_leads FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenants_member_read ON tenants;
CREATE POLICY tenants_member_read ON tenants
    FOR SELECT TO municipal_app
    USING (municipal_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS memberships_self_read ON tenant_memberships;
CREATE POLICY memberships_self_read ON tenant_memberships
    FOR SELECT TO municipal_app
    USING (external_user_id = municipal_current_user_id());

DROP POLICY IF EXISTS tenant_leads_member_read ON tenant_trade_leads;
CREATE POLICY tenant_leads_member_read ON tenant_trade_leads
    FOR SELECT TO municipal_app
    USING (municipal_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS projects_member_read ON projects;
CREATE POLICY projects_member_read ON projects
    FOR SELECT TO municipal_app
    USING (
        EXISTS (
            SELECT 1
            FROM trade_leads AS lead
            JOIN tenant_trade_leads AS tenant_lead ON tenant_lead.lead_id = lead.lead_id
            WHERE lead.project_id = projects.project_id
              AND municipal_is_tenant_member(tenant_lead.tenant_id)
        )
    );

DROP POLICY IF EXISTS permits_member_read ON permits_and_filings;
CREATE POLICY permits_member_read ON permits_and_filings
    FOR SELECT TO municipal_app
    USING (
        EXISTS (
            SELECT 1
            FROM trade_leads AS lead
            JOIN tenant_trade_leads AS tenant_lead ON tenant_lead.lead_id = lead.lead_id
            WHERE lead.project_id = permits_and_filings.project_id
              AND municipal_is_tenant_member(tenant_lead.tenant_id)
        )
    );

DROP POLICY IF EXISTS leads_member_read ON trade_leads;
CREATE POLICY leads_member_read ON trade_leads
    FOR SELECT TO municipal_app
    USING (
        EXISTS (
            SELECT 1
            FROM tenant_trade_leads AS tenant_lead
            WHERE tenant_lead.lead_id = trade_leads.lead_id
              AND municipal_is_tenant_member(tenant_lead.tenant_id)
        )
    );

DROP POLICY IF EXISTS projects_ingest_all ON projects;
CREATE POLICY projects_ingest_all ON projects
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS permits_ingest_all ON permits_and_filings;
CREATE POLICY permits_ingest_all ON permits_and_filings
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS leads_ingest_all ON trade_leads;
CREATE POLICY leads_ingest_all ON trade_leads
    FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);

INSERT INTO schema_migrations(version)
VALUES ('0001_initial_schema_and_rls')
ON CONFLICT (version) DO NOTHING;

COMMIT;
