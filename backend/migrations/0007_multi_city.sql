-- Multi-city (DFW) support: coverage areas, per-city measured bid windows,
-- and city-level service areas on subscriptions.
-- Run once as neondb_owner after 0006_public_stats.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0006_public_stats') THEN
        RAISE EXCEPTION 'Apply 0006_public_stats.sql before this migration';
    END IF;
END
$$;

-- Cities we ingest, maintained by the pipeline from configs/cities/*.yaml.
CREATE TABLE IF NOT EXISTS coverage_areas (
    jurisdiction TEXT PRIMARY KEY,            -- e.g. 'Fort Worth, TX' (matches projects.jurisdiction)
    display_name TEXT NOT NULL,               -- e.g. 'Fort Worth'
    metro TEXT NOT NULL,                      -- e.g. 'Dallas-Fort Worth'
    is_live BOOLEAN NOT NULL DEFAULT TRUE,
    last_ingested_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Measured days from base building permit to each trade's first permit, per city.
CREATE TABLE IF NOT EXISTS trade_permit_timing (
    jurisdiction TEXT NOT NULL,
    trade TEXT NOT NULL,
    median_days NUMERIC NOT NULL,
    p75_days NUMERIC NOT NULL,
    sample_size INTEGER NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (jurisdiction, trade)
);

-- Public reference data (no tenant or personal data): readable by the app, written by ingestion.
REVOKE ALL ON coverage_areas, trade_permit_timing FROM PUBLIC, municipal_app, municipal_ingest;
GRANT SELECT ON coverage_areas, trade_permit_timing TO municipal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON coverage_areas, trade_permit_timing TO municipal_ingest;
ALTER TABLE coverage_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE coverage_areas FORCE ROW LEVEL SECURITY;
ALTER TABLE trade_permit_timing ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_permit_timing FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coverage_public_read ON coverage_areas;
CREATE POLICY coverage_public_read ON coverage_areas FOR SELECT TO municipal_app USING (TRUE);
DROP POLICY IF EXISTS coverage_ingest_all ON coverage_areas;
CREATE POLICY coverage_ingest_all ON coverage_areas FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS timing_public_read ON trade_permit_timing;
CREATE POLICY timing_public_read ON trade_permit_timing FOR SELECT TO municipal_app USING (TRUE);
DROP POLICY IF EXISTS timing_ingest_all ON trade_permit_timing;
CREATE POLICY timing_ingest_all ON trade_permit_timing FOR ALL TO municipal_ingest USING (TRUE) WITH CHECK (TRUE);

-- Service area: JSON list of jurisdictions; NULL = every covered city.
ALTER TABLE tenant_subscriptions ADD COLUMN IF NOT EXISTS jurisdictions TEXT NULL;

-- Same signature as 0003; now also honours the subscription's cities.
CREATE OR REPLACE FUNCTION municipal_update_my_subscription(
    target_tenant_id UUID,
    new_trades TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    allowed CONSTANT TEXT[] := ARRAY['COMMERCIAL_HVAC', 'ELECTRICAL_UPGRADE', 'PLUMBING'];
    clean_trades TEXT[];
    sub public.tenant_subscriptions%ROWTYPE;
    assigned INTEGER;
BEGIN
    IF public.municipal_current_user_id() IS NULL
       OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    SELECT array_agg(DISTINCT t ORDER BY t) INTO clean_trades FROM unnest(new_trades) AS t;
    IF clean_trades IS NULL OR NOT clean_trades <@ allowed THEN
        RAISE EXCEPTION 'trades must be a non-empty subset of %', allowed USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.tenant_subscriptions (tenant_id, trades)
    VALUES (target_tenant_id, to_jsonb(clean_trades)::TEXT)
    ON CONFLICT (tenant_id) DO UPDATE
        SET trades = EXCLUDED.trades, is_active = TRUE, updated_at = now()
    RETURNING * INTO sub;

    -- Same matching rule as MetroRepository.assign_leads_to_tenants().
    WITH desired AS (
        SELECT lead.lead_id
        FROM public.trade_leads AS lead
        JOIN public.projects AS project ON project.project_id = lead.project_id
        WHERE lead.is_active
          AND lead.trade = ANY (clean_trades)
          AND lead.priority_score >= sub.min_priority
          AND (sub.zip_codes IS NULL OR sub.zip_codes::jsonb ? project.zip_code)
          AND (sub.jurisdictions IS NULL OR sub.jurisdictions::jsonb ? project.jurisdiction)
    ),
    removed AS (
        DELETE FROM public.tenant_trade_leads AS link
        USING public.trade_leads AS lead
        WHERE link.tenant_id = target_tenant_id
          AND lead.lead_id = link.lead_id
          AND lead.is_active
          AND link.lead_id NOT IN (SELECT lead_id FROM desired)
    ),
    added AS (
        INSERT INTO public.tenant_trade_leads (tenant_id, lead_id)
        SELECT target_tenant_id, lead_id FROM desired
        ON CONFLICT DO NOTHING
    )
    SELECT count(*) INTO assigned FROM desired;
    RETURN assigned;
END
$$;

-- Change a company's cities and ZIP codes (NULL/empty = all); re-links leads immediately.
CREATE OR REPLACE FUNCTION municipal_set_my_service_area(
    target_tenant_id UUID,
    new_jurisdictions TEXT[],
    new_zip_codes TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    clean_jurisdictions TEXT[];
    clean_zips TEXT[];
    current_trades TEXT[];
BEGIN
    IF public.municipal_current_user_id() IS NULL
       OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    SELECT array_agg(DISTINCT j ORDER BY j) INTO clean_jurisdictions FROM unnest(new_jurisdictions) AS j WHERE j IS NOT NULL;
    IF clean_jurisdictions IS NOT NULL AND EXISTS (
        SELECT 1 FROM unnest(clean_jurisdictions) AS j
        WHERE NOT EXISTS (SELECT 1 FROM public.coverage_areas AS c WHERE c.jurisdiction = j AND c.is_live)
    ) THEN
        RAISE EXCEPTION 'unknown or unavailable city' USING ERRCODE = '22023';
    END IF;

    SELECT array_agg(DISTINCT z ORDER BY z) INTO clean_zips FROM unnest(new_zip_codes) AS z WHERE z IS NOT NULL;
    IF clean_zips IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(clean_zips) AS z WHERE z !~ '^\d{5}$') THEN
        RAISE EXCEPTION 'ZIP codes must be 5 digits' USING ERRCODE = '22023';
    END IF;

    UPDATE public.tenant_subscriptions
       SET jurisdictions = CASE WHEN clean_jurisdictions IS NULL THEN NULL ELSE to_jsonb(clean_jurisdictions)::TEXT END,
           zip_codes = CASE WHEN clean_zips IS NULL THEN NULL ELSE to_jsonb(clean_zips)::TEXT END,
           updated_at = now()
     WHERE tenant_id = target_tenant_id
    RETURNING ARRAY(SELECT jsonb_array_elements_text(trades::jsonb)) INTO current_trades;

    RETURN public.municipal_update_my_subscription(target_tenant_id, current_trades);
END
$$;

REVOKE ALL ON FUNCTION municipal_set_my_service_area(UUID, TEXT[], TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_set_my_service_area(UUID, TEXT[], TEXT[]) TO municipal_app;

-- Public coverage list for the home page and city pickers (aggregates only).
CREATE OR REPLACE FUNCTION municipal_public_coverage()
RETURNS TABLE (jurisdiction TEXT, display_name TEXT, metro TEXT, open_jobs INTEGER, last_ingested_at TIMESTAMPTZ)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT c.jurisdiction, c.display_name, c.metro,
           (SELECT count(DISTINCT l.project_id)
              FROM public.trade_leads AS l
              JOIN public.projects AS p ON p.project_id = l.project_id
             WHERE l.is_active AND p.jurisdiction = c.jurisdiction)::INTEGER,
           c.last_ingested_at
      FROM public.coverage_areas AS c
     WHERE c.is_live
     ORDER BY 4 DESC, c.display_name
$$;

REVOKE ALL ON FUNCTION municipal_public_coverage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_public_coverage() TO municipal_app;

INSERT INTO coverage_areas (jurisdiction, display_name, metro, last_ingested_at)
VALUES ('Dallas, TX', 'Dallas', 'Dallas-Fort Worth', (SELECT max(ingested_at) FROM permits_and_filings))
ON CONFLICT (jurisdiction) DO NOTHING;

INSERT INTO schema_migrations(version)
VALUES ('0007_multi_city')
ON CONFLICT (version) DO NOTHING;

COMMIT;
