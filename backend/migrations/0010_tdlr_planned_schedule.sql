BEGIN;

ALTER TABLE permits_and_filings ADD COLUMN IF NOT EXISTS tdlr_schedule JSON;

COMMIT;
