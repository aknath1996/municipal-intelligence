BEGIN;

-- Enriched, verified business contact details on cached contractor profiles
-- (official business phone/website/state license only — never personal PII).
ALTER TABLE contractors
    ADD COLUMN IF NOT EXISTS business_phone TEXT,
    ADD COLUMN IF NOT EXISTS business_website TEXT,
    ADD COLUMN IF NOT EXISTS tdlr_license_number TEXT,
    ADD COLUMN IF NOT EXISTS tdlr_license_type TEXT,
    ADD COLUMN IF NOT EXISTS tdlr_enriched_at TIMESTAMPTZ;

INSERT INTO schema_migrations(version)
VALUES ('0019_contractor_business_contact')
ON CONFLICT (version) DO NOTHING;

COMMIT;
