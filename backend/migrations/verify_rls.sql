BEGIN;

INSERT INTO tenants (tenant_id, name) VALUES
    ('10000000-0000-0000-0000-000000000001', 'RLS test tenant A'),
    ('20000000-0000-0000-0000-000000000002', 'RLS test tenant B');

INSERT INTO tenant_memberships (tenant_id, external_user_id) VALUES
    ('10000000-0000-0000-0000-000000000001', 'rls-test-user-a'),
    ('20000000-0000-0000-0000-000000000002', 'rls-test-user-b');

INSERT INTO projects (
    project_id, canonical_address, normalized_address_key, jurisdiction,
    created_at, updated_at
) VALUES
    ('rls-test-project-a', '100 Test St', '100 test st', 'Dallas, TX', now(), now()),
    ('rls-test-project-b', '200 Test St', '200 test st', 'Dallas, TX', now(), now());

INSERT INTO trade_leads (
    lead_id, project_id, trade, priority_score, created_at, updated_at
) VALUES
    ('rls-test-lead-a', 'rls-test-project-a', 'COMMERCIAL_HVAC', 50, now(), now()),
    ('rls-test-lead-b', 'rls-test-project-b', 'PLUMBING', 50, now(), now());

INSERT INTO permits_and_filings (
    filing_id, project_id, source, external_permit_number, permit_type_raw,
    raw_street_address, normalized_address_key, city, source_url, ingested_at
) VALUES
    ('rls-test-filing-a', 'rls-test-project-a', 'test', 'test-a', 'Building permit',
     '100 Test St', '100 test st', 'Dallas', 'https://example.invalid/a', now()),
    ('rls-test-filing-b', 'rls-test-project-b', 'test', 'test-b', 'Building permit',
     '200 Test St', '200 test st', 'Dallas', 'https://example.invalid/b', now());

INSERT INTO tenant_trade_leads (tenant_id, lead_id) VALUES
    ('10000000-0000-0000-0000-000000000001', 'rls-test-lead-a'),
    ('20000000-0000-0000-0000-000000000002', 'rls-test-lead-b');

SET LOCAL ROLE municipal_app;

SELECT set_config('app.current_user_id', '', TRUE);
DO $$
BEGIN
    IF (SELECT count(*) FROM tenants) <> 0
       OR (SELECT count(*) FROM tenant_trade_leads) <> 0
       OR (SELECT count(*) FROM trade_leads) <> 0
       OR (SELECT count(*) FROM projects) <> 0
       OR (SELECT count(*) FROM permits_and_filings) <> 0 THEN
        RAISE EXCEPTION 'RLS failed closed: rows visible without a user identity';
    END IF;
END
$$;

SELECT set_config('app.current_user_id', 'rls-test-user-a', TRUE);
DO $$
BEGIN
    IF (SELECT count(*) FROM tenants) <> 1
       OR (SELECT count(*) FROM tenant_trade_leads) <> 1
       OR (SELECT count(*) FROM trade_leads) <> 1
       OR (SELECT count(*) FROM projects) <> 1
       OR (SELECT count(*) FROM permits_and_filings) <> 1 THEN
        RAISE EXCEPTION 'RLS failed: tenant A did not see exactly its linked rows';
    END IF;

    IF EXISTS (SELECT 1 FROM trade_leads WHERE lead_id = 'rls-test-lead-b')
       OR EXISTS (SELECT 1 FROM projects WHERE project_id = 'rls-test-project-b')
       OR EXISTS (SELECT 1 FROM permits_and_filings WHERE filing_id = 'rls-test-filing-b') THEN
        RAISE EXCEPTION 'RLS failed: tenant A can see tenant B rows';
    END IF;
END
$$;

ROLLBACK;
