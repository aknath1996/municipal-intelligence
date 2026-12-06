BEGIN;

-- The exact live building permit or TDLR registration a project's leads are based on.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS signal_filing_id TEXT;

COMMIT;
