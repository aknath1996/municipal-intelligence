BEGIN;

-- Fetching and building are separate stages. The fetch stage marks what each
-- source returned in its latest successful fetch; the build stage reads only
-- stored data, so a source outage never blocks scoring or lead updates.
ALTER TABLE permits_and_filings ADD COLUMN IF NOT EXISTS source_state TEXT;

-- Backfill from the last combined run: within each source and city, the rows
-- that run re-saved carry its ingestion timestamp (created seconds apart);
-- rows it didn't return kept an older one.
UPDATE permits_and_filings AS f
   SET source_state = 'IN_WINDOW'
  FROM (
      SELECT source, city, max(ingested_at) AS latest
        FROM permits_and_filings
       GROUP BY source, city
  ) AS l
 WHERE f.source = l.source
   AND f.city = l.city
   AND f.source_state IS NULL
   AND f.ingested_at >= l.latest - interval '2 minutes';

CREATE TABLE IF NOT EXISTS source_fetch_status (
    source_id TEXT PRIMARY KEY,
    last_attempt_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    last_rows INTEGER,
    last_error TEXT
);
REVOKE ALL ON source_fetch_status FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON source_fetch_status TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0014_separate_fetch_and_build')
ON CONFLICT (version) DO NOTHING;

COMMIT;
