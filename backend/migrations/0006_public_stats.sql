-- Public, aggregate-only marketing numbers for the home page.
-- Run once as neondb_owner after 0005_self_serve_company_and_trial.sql.
--
-- Returns counts and totals only: no addresses, names, permit numbers or any
-- per-job data, so anonymous visitors can see that the data is real without
-- seeing leads. Callable by municipal_app without a user identity.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM schema_migrations WHERE version = '0005_self_serve_company_and_trial'
    ) THEN
        RAISE EXCEPTION 'Apply 0005_self_serve_company_and_trial.sql before this migration';
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION municipal_public_stats()
RETURNS TABLE (
    open_jobs INTEGER,
    new_this_week INTEGER,
    hvac_jobs INTEGER,
    electrical_jobs INTEGER,
    plumbing_jobs INTEGER,
    stated_value_usd NUMERIC,
    data_as_of TIMESTAMPTZ
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH open_leads AS (
        SELECT project_id, trade FROM public.trade_leads WHERE is_active
    ),
    open_projects AS (
        SELECT DISTINCT project_id FROM open_leads
    ),
    recent AS (
        -- Jobs whose building permit or state registration was filed in the last 7 days.
        SELECT DISTINCT f.project_id
        FROM public.permits_and_filings AS f
        JOIN open_projects AS op ON op.project_id = f.project_id
        WHERE (f.is_building_permit OR f.source = 'TDLR_TABS')
          AND f.filed_date >= now() - interval '7 days'
    )
    SELECT
        (SELECT count(*) FROM open_projects)::INTEGER,
        (SELECT count(*) FROM recent)::INTEGER,
        (SELECT count(DISTINCT project_id) FROM open_leads WHERE trade = 'COMMERCIAL_HVAC')::INTEGER,
        (SELECT count(DISTINCT project_id) FROM open_leads WHERE trade = 'ELECTRICAL_UPGRADE')::INTEGER,
        (SELECT count(DISTINCT project_id) FROM open_leads WHERE trade = 'PLUMBING')::INTEGER,
        (SELECT coalesce(sum(p.latest_valuation_usd), 0)::NUMERIC
           FROM public.projects AS p JOIN open_projects AS op ON op.project_id = p.project_id),
        (SELECT max(ingested_at) FROM public.permits_and_filings)
$$;

REVOKE ALL ON FUNCTION municipal_public_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_public_stats() TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0006_public_stats')
ON CONFLICT (version) DO NOTHING;

COMMIT;
