-- Self-serve company setup, 30-day trial, optional contractor license badge.
-- Run once as neondb_owner after 0004_lead_status_and_geocoding.sql.
--
-- municipal_app still has no table write grants. New users create their
-- company only through municipal_create_my_company(); leads are readable
-- only while the company's plan is ACTIVE or its trial has not ended
-- (municipal_tenant_has_lead_access), enforced by RLS.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM schema_migrations WHERE version = '0004_lead_status_and_geocoding'
    ) THEN
        RAISE EXCEPTION 'Apply 0004_lead_status_and_geocoding.sql before this migration';
    END IF;
END
$$;

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS plan_status TEXT NOT NULL DEFAULT 'TRIALING',
    ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS company_phone TEXT NULL,
    ADD COLUMN IF NOT EXISTS website TEXT NULL,
    ADD COLUMN IF NOT EXISTS license_number TEXT NULL,
    ADD COLUMN IF NOT EXISTS license_type TEXT NULL,
    ADD COLUMN IF NOT EXISTS license_business_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS license_expires_on DATE NULL,
    ADD COLUMN IF NOT EXISTS license_verified_at TIMESTAMPTZ NULL;

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_plan_status_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_status_check
    CHECK (plan_status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED'));

-- Companies that existed before self-serve were provisioned by us: keep them active.
UPDATE tenants SET plan_status = 'ACTIVE' WHERE trial_ends_at IS NULL AND plan_status = 'TRIALING';

-- One verified license per company (also limits repeat free trials).
CREATE UNIQUE INDEX IF NOT EXISTS ux_tenants_verified_license
    ON tenants (license_type, license_number) WHERE license_verified_at IS NOT NULL;

ALTER TABLE tenant_memberships
    ADD COLUMN IF NOT EXISTS job_title TEXT NULL,
    ADD COLUMN IF NOT EXISTS terms_version TEXT NULL,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ NULL;

CREATE OR REPLACE FUNCTION municipal_tenant_has_lead_access(target_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT public.municipal_is_tenant_member(target_tenant_id)
       AND EXISTS (
            SELECT 1 FROM public.tenants AS t
            WHERE t.tenant_id = target_tenant_id
              AND (t.plan_status = 'ACTIVE'
                   OR (t.plan_status = 'TRIALING' AND t.trial_ends_at > now()))
       )
$$;

REVOKE ALL ON FUNCTION municipal_tenant_has_lead_access(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_tenant_has_lead_access(UUID) TO municipal_app;

-- Lead data now requires an active plan or trial, not just membership.
DROP POLICY IF EXISTS tenant_leads_member_read ON tenant_trade_leads;
CREATE POLICY tenant_leads_member_read ON tenant_trade_leads
    FOR SELECT TO municipal_app
    USING (municipal_tenant_has_lead_access(tenant_id));

DROP POLICY IF EXISTS leads_member_read ON trade_leads;
CREATE POLICY leads_member_read ON trade_leads
    FOR SELECT TO municipal_app
    USING (EXISTS (
        SELECT 1 FROM tenant_trade_leads AS tl
        WHERE tl.lead_id = trade_leads.lead_id
          AND municipal_tenant_has_lead_access(tl.tenant_id)
    ));

DROP POLICY IF EXISTS projects_member_read ON projects;
CREATE POLICY projects_member_read ON projects
    FOR SELECT TO municipal_app
    USING (EXISTS (
        SELECT 1 FROM trade_leads AS lead
        JOIN tenant_trade_leads AS tl ON tl.lead_id = lead.lead_id
        WHERE lead.project_id = projects.project_id
          AND municipal_tenant_has_lead_access(tl.tenant_id)
    ));

DROP POLICY IF EXISTS permits_member_read ON permits_and_filings;
CREATE POLICY permits_member_read ON permits_and_filings
    FOR SELECT TO municipal_app
    USING (EXISTS (
        SELECT 1 FROM trade_leads AS lead
        JOIN tenant_trade_leads AS tl ON tl.lead_id = lead.lead_id
        WHERE lead.project_id = permits_and_filings.project_id
          AND municipal_tenant_has_lead_access(tl.tenant_id)
    ));

CREATE OR REPLACE FUNCTION municipal_create_my_company(
    company_name TEXT,
    trades TEXT[],
    zip_codes TEXT[],
    company_phone TEXT,
    website TEXT,
    job_title TEXT,
    terms_version TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor TEXT := public.municipal_current_user_id();
    clean_name TEXT := btrim(regexp_replace(coalesce(company_name, ''), '\s+', ' ', 'g'));
    clean_zips TEXT[];
    new_tenant UUID;
BEGIN
    IF actor IS NULL THEN
        RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.tenant_memberships WHERE external_user_id = actor) THEN
        RAISE EXCEPTION 'you already belong to a company' USING ERRCODE = '23505';
    END IF;
    IF char_length(clean_name) NOT BETWEEN 2 AND 120 THEN
        RAISE EXCEPTION 'company name must be 2-120 characters' USING ERRCODE = '22023';
    END IF;
    IF coalesce(btrim(terms_version), '') = '' THEN
        RAISE EXCEPTION 'terms must be accepted' USING ERRCODE = '22023';
    END IF;

    SELECT array_agg(DISTINCT z ORDER BY z) INTO clean_zips FROM unnest(zip_codes) AS z WHERE z IS NOT NULL;
    IF clean_zips IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(clean_zips) AS z WHERE z !~ '^\d{5}$') THEN
        RAISE EXCEPTION 'ZIP codes must be 5 digits' USING ERRCODE = '22023';
    END IF;

    BEGIN
        INSERT INTO public.tenants (name, created_at, plan_status, trial_ends_at, company_phone, website)
        VALUES (clean_name, now(), 'TRIALING', now() + interval '30 days',
                nullif(btrim(company_phone), ''), nullif(btrim(website), ''))
        RETURNING tenant_id INTO new_tenant;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'a company with this name is already registered' USING ERRCODE = '23505';
    END;

    INSERT INTO public.tenant_memberships (tenant_id, external_user_id, role, created_at, job_title, terms_version, terms_accepted_at)
    VALUES (new_tenant, actor, 'owner', now(), nullif(btrim(job_title), ''), btrim(terms_version), now());

    INSERT INTO public.tenant_subscriptions (tenant_id, trades, zip_codes)
    VALUES (new_tenant, '[]', CASE WHEN clean_zips IS NULL THEN NULL ELSE to_jsonb(clean_zips)::TEXT END);

    -- Validates trades and links matching leads (same rule as the pipeline).
    PERFORM public.municipal_update_my_subscription(new_tenant, trades);
    RETURN new_tenant;
END
$$;

REVOKE ALL ON FUNCTION municipal_create_my_company(TEXT, TEXT[], TEXT[], TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_create_my_company(TEXT, TEXT[], TEXT[], TEXT, TEXT, TEXT, TEXT) TO municipal_app;

-- Called by the app server only after it verified the license against the
-- state's public TDLR license data (data.texas.gov 7358-krk7).
CREATE OR REPLACE FUNCTION municipal_set_my_license(
    target_tenant_id UUID,
    number TEXT,
    kind TEXT,
    business_name TEXT,
    expires_on DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF public.municipal_current_user_id() IS NULL OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;
    BEGIN
        UPDATE public.tenants
           SET license_number = btrim(number), license_type = kind, license_business_name = business_name,
               license_expires_on = expires_on, license_verified_at = now()
         WHERE tenant_id = target_tenant_id;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'this license is already linked to another company' USING ERRCODE = '23505';
    END;
END
$$;

REVOKE ALL ON FUNCTION municipal_set_my_license(UUID, TEXT, TEXT, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_set_my_license(UUID, TEXT, TEXT, TEXT, DATE) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0005_self_serve_company_and_trial')
ON CONFLICT (version) DO NOTHING;

COMMIT;
