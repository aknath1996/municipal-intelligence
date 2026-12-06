BEGIN;

-- "Later" on the Today page: hide a job from Today until a date, for the whole company.
CREATE TABLE IF NOT EXISTS tenant_project_snooze (
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    until DATE NOT NULL,
    snoozed_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, project_id)
);

REVOKE ALL ON tenant_project_snooze FROM PUBLIC, municipal_app, municipal_ingest;
GRANT SELECT ON tenant_project_snooze TO municipal_app;

ALTER TABLE tenant_project_snooze ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_project_snooze FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_snooze_member_read ON tenant_project_snooze;
CREATE POLICY project_snooze_member_read ON tenant_project_snooze
    FOR SELECT TO municipal_app
    USING (municipal_is_tenant_member(tenant_id));

-- NULL `until_date` clears the snooze.
CREATE OR REPLACE FUNCTION municipal_snooze_project(
    target_tenant_id UUID,
    target_project_id TEXT,
    until_date DATE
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

    IF NOT EXISTS (
        SELECT 1
        FROM public.tenant_trade_leads AS link
        JOIN public.trade_leads AS lead ON lead.lead_id = link.lead_id
        WHERE link.tenant_id = target_tenant_id
          AND lead.project_id = target_project_id
    ) THEN
        RAISE EXCEPTION 'job is not assigned to this tenant' USING ERRCODE = '42501';
    END IF;

    IF until_date IS NULL THEN
        DELETE FROM public.tenant_project_snooze
        WHERE tenant_id = target_tenant_id AND project_id = target_project_id;
    ELSE
        IF until_date > current_date + 90 THEN
            RAISE EXCEPTION 'snooze for at most 90 days' USING ERRCODE = '22023';
        END IF;
        INSERT INTO public.tenant_project_snooze (tenant_id, project_id, until, snoozed_by)
        VALUES (target_tenant_id, target_project_id, until_date, actor)
        ON CONFLICT (tenant_id, project_id) DO UPDATE
            SET until = EXCLUDED.until, snoozed_by = EXCLUDED.snoozed_by, created_at = now();
    END IF;
END
$$;

REVOKE ALL ON FUNCTION municipal_snooze_project(UUID, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_snooze_project(UUID, TEXT, DATE) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0015_today_snooze')
ON CONFLICT (version) DO NOTHING;

COMMIT;
