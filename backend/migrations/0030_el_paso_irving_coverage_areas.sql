-- Add El Paso and Irving to coverage_areas (TDLR TABS only).
-- TDLR city IDs reused from the SpecRoute project's verified lookup table:
--   El Paso = 522, Irving = 821.
-- verifies_trade_permits=FALSE: no city permit feed wired yet, so only
-- EARLY_TDLR_REGISTRATION leads are generated for these cities.
-- Run once as neondb_owner after 0029_houston_sa_coverage_areas.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0029_houston_sa_coverage_areas') THEN
        RAISE EXCEPTION 'Apply 0029_houston_sa_coverage_areas.sql before this migration';
    END IF;
END
$$;

-- El Paso: TDLR-only (own metro). City permit feed not yet evaluated.
INSERT INTO coverage_areas (jurisdiction, display_name, metro, verifies_trade_permits)
VALUES ('El Paso, TX', 'El Paso', 'El Paso', FALSE)
ON CONFLICT (jurisdiction) DO UPDATE
    SET display_name           = EXCLUDED.display_name,
        metro                  = EXCLUDED.metro,
        verifies_trade_permits = EXCLUDED.verifies_trade_permits,
        is_live                = TRUE,
        updated_at             = now();

-- Irving: TDLR-only (Dallas-Fort Worth metro). City permit feed not yet evaluated.
INSERT INTO coverage_areas (jurisdiction, display_name, metro, verifies_trade_permits)
VALUES ('Irving, TX', 'Irving', 'Dallas-Fort Worth', FALSE)
ON CONFLICT (jurisdiction) DO UPDATE
    SET display_name           = EXCLUDED.display_name,
        metro                  = EXCLUDED.metro,
        verifies_trade_permits = EXCLUDED.verifies_trade_permits,
        is_live                = TRUE,
        updated_at             = now();

INSERT INTO schema_migrations(version)
VALUES ('0030_el_paso_irving_coverage_areas')
ON CONFLICT (version) DO NOTHING;

COMMIT;
