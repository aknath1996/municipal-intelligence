-- Upgrade San Antonio to full trade verification.
-- The new ckan_permits connector (tx_san_antonio_ckan) ingests San Antonio's
-- "Permits Issued" CSV, which includes separate Mechanical/Electrical/Plumbing
-- trade permits. MISSING_TRADE_PERMIT detection now works for SA exactly as in
-- Dallas/Fort Worth/Austin, so verifies_trade_permits flips FALSE -> TRUE.
-- Run once as neondb_owner after 0030_el_paso_irving_coverage_areas.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0030_el_paso_irving_coverage_areas') THEN
        RAISE EXCEPTION 'Apply 0030_el_paso_irving_coverage_areas.sql before this migration';
    END IF;
END
$$;

UPDATE coverage_areas
   SET verifies_trade_permits = TRUE,
       updated_at             = now()
 WHERE jurisdiction = 'San Antonio, TX';

INSERT INTO schema_migrations(version)
VALUES ('0031_san_antonio_full_trade_verification')
ON CONFLICT (version) DO NOTHING;

COMMIT;
