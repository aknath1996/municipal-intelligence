-- GC Quote Desk (/rfq) for MinLane — Inbound Commercial MEP Bid Requests.
-- General Contractors, Property Managers & Developers submit free MEP bid requests;
-- admin@minlane.com routes qualified requests privately to 1-3 active paid MinLane subscribers.
-- Run once as neondb_owner after 0032_seven_day_trial.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0032_seven_day_trial') THEN
        RAISE EXCEPTION 'Apply 0032_seven_day_trial.sql before this migration';
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS minlane_rfqs (
    rfq_id                TEXT PRIMARY KEY,
    project_name          TEXT NOT NULL,
    city                  TEXT NOT NULL,
    state                 TEXT NOT NULL DEFAULT 'TX',
    trade                 TEXT NOT NULL
        CHECK (trade IN ('COMMERCIAL_HVAC', 'ELECTRICAL_UPGRADE', 'PLUMBING')),
    project_size          TEXT NULL,
    bid_deadline          TEXT NOT NULL,
    scope_notes           TEXT NULL,
    gc_name               TEXT NOT NULL,
    gc_company            TEXT NOT NULL,
    gc_email              TEXT NOT NULL,
    gc_phone              TEXT NULL,
    status                TEXT NOT NULL DEFAULT 'NEW'
        CHECK (status IN ('NEW', 'ROUTED', 'CLAIMED', 'QUOTED', 'WON', 'CLOSED')),
    routed_partner_org    TEXT NULL,
    claimed_by_email      TEXT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_minlane_rfqs_status_created
    ON minlane_rfqs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_minlane_rfqs_city_trade
    ON minlane_rfqs (city, trade);

GRANT SELECT, INSERT, UPDATE ON minlane_rfqs TO municipal_app;
GRANT SELECT, INSERT, UPDATE ON minlane_rfqs TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0033_gc_quote_desk_rfqs')
ON CONFLICT (version) DO NOTHING;

COMMIT;
