BEGIN;

-- Track Google Places ID and enrichment timestamp on cached contractor profiles
-- so business phone/website refreshes every 30 days within Places API terms.
ALTER TABLE contractors
    ADD COLUMN IF NOT EXISTS google_place_id TEXT,
    ADD COLUMN IF NOT EXISTS places_enriched_at TIMESTAMPTZ;

INSERT INTO schema_migrations(version)
VALUES ('0020_contractor_google_places')
ON CONFLICT (version) DO NOTHING;

COMMIT;
