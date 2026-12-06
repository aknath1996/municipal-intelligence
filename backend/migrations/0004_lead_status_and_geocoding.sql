-- Lead workflow (per-company status on each job) and map coordinates.
-- Run once as neondb_owner after 0003_ui_subscription_and_project_name.sql.
--
-- municipal_app stays without table write grants: members change a job's
-- status only through municipal_set_project_status(), which re-checks
-- membership and that the job is actually assigned to their company.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM schema_migrations WHERE version = '0003_ui_subscription_and_project_name'
    ) THEN
        RAISE EXCEPTION 'Apply 0003_ui_subscription_and_project_name.sql before this migration';
    END IF;
END
$$;

-- Map coordinates (US Census Geocoder; see adapters/geocoding/census.py).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS geocoded_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS tenant_project_status (
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('SAVED', 'CONTACTED', 'BIDDING', 'WON', 'LOST', 'NOT_A_FIT')),
    updated_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, project_id)
);
CREATE INDEX IF NOT EXISTS ix_tenant_project_status_status ON tenant_project_status(tenant_id, status);

REVOKE ALL ON tenant_project_status FROM PUBLIC, municipal_app, municipal_ingest;
GRANT SELECT ON tenant_project_status TO municipal_app;

ALTER TABLE tenant_project_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_project_status FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_status_member_read ON tenant_project_status;
CREATE POLICY project_status_member_read ON tenant_project_status
    FOR SELECT TO municipal_app
    USING (municipal_is_tenant_member(tenant_id));

-- 'NEW' clears the status (the job returns to the inbox).
CREATE OR REPLACE FUNCTION municipal_set_project_status(
    target_tenant_id UUID,
    target_project_id TEXT,
    new_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor TEXT := public.municipal_current_user_id();
BEGIN
    IF actor IS NULL OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    IF new_status NOT IN ('NEW', 'SAVED', 'CONTACTED', 'BIDDING', 'WON', 'LOST', 'NOT_A_FIT') THEN
        RAISE EXCEPTION 'invalid status %', new_status USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tenant_trade_leads AS link
        JOIN public.trade_leads AS lead ON lead.lead_id = link.lead_id
        WHERE link.tenant_id = target_tenant_id
          AND lead.project_id = target_project_id
    ) THEN
        RAISE EXCEPTION 'job is not assigned to this tenant' USING ERRCODE = '42501';
    END IF;

    IF new_status = 'NEW' THEN
        DELETE FROM public.tenant_project_status
        WHERE tenant_id = target_tenant_id AND project_id = target_project_id;
    ELSE
        INSERT INTO public.tenant_project_status (tenant_id, project_id, status, updated_by)
        VALUES (target_tenant_id, target_project_id, new_status, actor)
        ON CONFLICT (tenant_id, project_id) DO UPDATE
            SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = now();
    END IF;
END
$$;

REVOKE ALL ON FUNCTION municipal_set_project_status(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_set_project_status(UUID, TEXT, TEXT) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0004_lead_status_and_geocoding')
ON CONFLICT (version) DO NOTHING;

COMMIT;
