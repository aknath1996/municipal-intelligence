BEGIN;

-- Why a lead's own record needs checking first (INCOMPLETE, CITY_HOLD,
-- UNRECOGNIZED_STATUS, CLOSED, UNCONFIRMED); NULL = nothing to flag.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS signal_check TEXT;
-- Other live building permits at the address in the lead window.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS other_building_permits INTEGER NOT NULL DEFAULT 0;
-- The source's own lot/block/legal description (Fort Worth), when complete.
ALTER TABLE permits_and_filings ADD COLUMN IF NOT EXISTS parcel_key TEXT;
-- A permit for the lead's trade filed on the same parcel under another address.
ALTER TABLE trade_leads ADD COLUMN IF NOT EXISTS same_parcel_permit JSON;

-- Projects some company has saved or is working, so ingestion can recheck
-- their records outside the normal fetch window. Returns project ids only:
-- the ingestion role still can't read tenant_project_status.
CREATE OR REPLACE FUNCTION municipal_tracked_project_ids()
RETURNS TABLE (project_id TEXT)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT DISTINCT s.project_id
    FROM public.tenant_project_status AS s
    WHERE s.status IN ('SAVED', 'CONTACTED', 'BIDDING')
$$;

REVOKE ALL ON FUNCTION municipal_tracked_project_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_tracked_project_ids() TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0009_tdlr_project_parties'), ('0010_tdlr_planned_schedule'),
       ('0011_project_signal_filing'), ('0012_lead_checks_and_tracked_rechecks')
ON CONFLICT (version) DO NOTHING;

COMMIT;
