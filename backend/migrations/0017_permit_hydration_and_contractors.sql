BEGIN;

-- Cached, normalized contractor profiles (business identity only — no personal
-- phone numbers, emails or residential addresses).
CREATE TABLE IF NOT EXISTS contractors (
    contractor_id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    license_number TEXT,
    license_type TEXT,
    source TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_contractors_normalized_name ON contractors (normalized_name);

-- Step B ("Index -> Hydrate"): cached official city-portal details for
-- qualified commercial building permits. Populated by `hydrate-permits` on a
-- polite, throttled queue and read by `build-leads` without network calls.
CREATE TABLE IF NOT EXISTS permit_hydration (
    filing_id TEXT PRIMARY KEY REFERENCES permits_and_filings(filing_id) ON DELETE CASCADE,
    portal_family TEXT NOT NULL,
    portal_record_url TEXT,
    portal_status TEXT,
    licensed_contractor_name TEXT,
    licensed_contractor_role TEXT,
    licensed_contractor_license TEXT,
    applicant_company TEXT,
    contractor_id TEXT REFERENCES contractors(contractor_id) ON DELETE SET NULL,
    hydrated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error TEXT
);
CREATE INDEX IF NOT EXISTS ix_permit_hydration_hydrated_at ON permit_hydration (hydrated_at);

REVOKE ALL ON contractors, permit_hydration FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON contractors, permit_hydration TO municipal_ingest;
GRANT SELECT ON contractors, permit_hydration TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0017_permit_hydration_and_contractors')
ON CONFLICT (version) DO NOTHING;

COMMIT;
