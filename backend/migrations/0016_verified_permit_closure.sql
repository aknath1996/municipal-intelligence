BEGIN;

ALTER TABLE permits_and_filings
    ADD COLUMN IF NOT EXISTS verified_closed_status TEXT,
    ADD COLUMN IF NOT EXISTS verified_closed_source_url TEXT,
    ADD COLUMN IF NOT EXISTS verified_closed_at TIMESTAMPTZ;

-- DallasNow manually verified 2026-12-06. Do not match by address.
UPDATE permits_and_filings
   SET verified_closed_status = 'Closed - Denied',
       verified_closed_source_url = 'https://aca-prod.accela.com/DALLASTX/Cap/CapDetail.aspx?Module=Building&TabName=Building&capID1=REC26&capID2=00000&capID3=02S01&agencyCode=DALLASTX',
       verified_closed_at = TIMESTAMPTZ '2026-12-06 18:00:00+00'
 WHERE filing_id = 'DALLAS_OPENDATA:COM-NEW-26-000388'
   AND verified_closed_at IS NULL;

COMMIT;
