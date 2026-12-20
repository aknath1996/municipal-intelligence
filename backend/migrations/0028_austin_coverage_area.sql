-- Add Austin, TX to coverage_areas (Socrata 3syk-w9eu verified 2026-12-20).
-- Austin has separate Building (BP) + trade (MP/EP/PP) permits in one feed,
-- so verifies_trade_permits=TRUE and MISSING_TRADE_PERMIT detection is live.
-- Houston and San Antonio are deferred: Houston has no record-level commercial
-- permit open data; San Antonio uses CKAN and needs a new connector.
-- Run once as neondb_owner after 0027_stripe_billing_and_bid_value.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0027_stripe_billing_and_bid_value') THEN
        RAISE EXCEPTION 'Apply 0027_stripe_billing_and_bid_value.sql before this migration';
    END IF;
END
$$;

INSERT INTO coverage_areas (jurisdiction, display_name, metro, verifies_trade_permits)
VALUES ('Austin, TX', 'Austin', 'Austin', TRUE)
ON CONFLICT (jurisdiction) DO UPDATE
    SET display_name         = EXCLUDED.display_name,
        metro                = EXCLUDED.metro,
        verifies_trade_permits = EXCLUDED.verifies_trade_permits,
        is_live              = TRUE,
        updated_at           = now();

INSERT INTO schema_migrations(version)
VALUES ('0028_austin_coverage_area')
ON CONFLICT (version) DO NOTHING;

COMMIT;
