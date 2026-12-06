-- Cities that publish building permits but no trade permits (Arlington,
-- Collin County cities): a weaker NEW_COMMERCIAL_PERMIT lead stage, and a
-- per-city flag so the app can say "trade status unknown" honestly.
-- Run once as neondb_owner after 0007_multi_city.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0007_multi_city') THEN
        RAISE EXCEPTION 'Apply 0007_multi_city.sql before this migration';
    END IF;
END
$$;

ALTER TABLE trade_leads DROP CONSTRAINT IF EXISTS trade_leads_lead_stage_check;
ALTER TABLE trade_leads ADD CONSTRAINT trade_leads_lead_stage_check
    CHECK (lead_stage IN ('MISSING_TRADE_PERMIT', 'EARLY_TDLR_REGISTRATION', 'NEW_COMMERCIAL_PERMIT'));

-- FALSE = the city's data has no trade permits, so leads there can't confirm
-- that a trade contractor is still unchosen. Maintained by the pipeline.
ALTER TABLE coverage_areas
    ADD COLUMN IF NOT EXISTS verifies_trade_permits BOOLEAN NOT NULL DEFAULT TRUE;

-- Return type changes, so the function is dropped and recreated.
DROP FUNCTION IF EXISTS municipal_public_coverage();
CREATE FUNCTION municipal_public_coverage()
RETURNS TABLE (
    jurisdiction TEXT,
    display_name TEXT,
    metro TEXT,
    open_jobs INTEGER,
    last_ingested_at TIMESTAMPTZ,
    verifies_trade_permits BOOLEAN
)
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
           c.last_ingested_at,
           c.verifies_trade_permits
      FROM public.coverage_areas AS c
     WHERE c.is_live
     ORDER BY 4 DESC, c.display_name
$$;

REVOKE ALL ON FUNCTION municipal_public_coverage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_public_coverage() TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0008_unverified_trade_cities')
ON CONFLICT (version) DO NOTHING;

COMMIT;
