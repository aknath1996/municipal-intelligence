-- Add Houston and San Antonio to coverage_areas (TDLR TABS only).
-- TDLR city IDs verified 2026-12-20 via browser network inspection:
--   Houston = 785, San Antonio = 1537.
-- verifies_trade_permits=FALSE: no city permit feed yet, so only
-- EARLY_TDLR_REGISTRATION leads are generated for these cities.
-- Run once as neondb_owner after 0028_austin_coverage_area.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0028_austin_coverage_area') THEN
        RAISE EXCEPTION 'Apply 0028_austin_coverage_area.sql before this migration';
    END IF;
END
$$;

-- Houston: TDLR-only (no record-level commercial permit open data available).
INSERT INTO coverage_areas (jurisdiction, display_name, metro, verifies_trade_permits)
VALUES ('Houston, TX', 'Houston', 'Houston', FALSE)
ON CONFLICT (jurisdiction) DO UPDATE
    SET display_name           = EXCLUDED.display_name,
        metro                  = EXCLUDED.metro,
        verifies_trade_permits = EXCLUDED.verifies_trade_permits,
        is_live                = TRUE,
        updated_at             = now();

-- San Antonio: TDLR-only (city uses CKAN API, not Socrata — connector TBD).
INSERT INTO coverage_areas (jurisdiction, display_name, metro, verifies_trade_permits)
VALUES ('San Antonio, TX', 'San Antonio', 'San Antonio', FALSE)
ON CONFLICT (jurisdiction) DO UPDATE
    SET display_name           = EXCLUDED.display_name,
        metro                  = EXCLUDED.metro,
        verifies_trade_permits = EXCLUDED.verifies_trade_permits,
        is_live                = TRUE,
        updated_at             = now();

INSERT INTO schema_migrations(version)
VALUES ('0029_houston_sa_coverage_areas')
ON CONFLICT (version) DO NOTHING;

COMMIT;
