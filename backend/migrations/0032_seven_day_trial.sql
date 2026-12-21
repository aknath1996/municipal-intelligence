-- Shorten self-serve free trial from 14 days to 7 days.
-- Run once as neondb_owner after 0031_san_antonio_full_trade_verification.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0031_san_antonio_full_trade_verification') THEN
        RAISE EXCEPTION 'Apply 0031_san_antonio_full_trade_verification.sql before this migration';
    END IF;
END
$$;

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
        VALUES (clean_name, now(), 'TRIALING', now() + interval '7 days',
                nullif(btrim(company_phone), ''), nullif(btrim(website), ''))
        RETURNING tenant_id INTO new_tenant;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'a company with this name is already registered' USING ERRCODE = '23505';
    END;

    INSERT INTO public.tenant_memberships (tenant_id, external_user_id, role, created_at, job_title, terms_version, terms_accepted_at)
    VALUES (new_tenant, actor, 'owner', now(), nullif(btrim(job_title), ''), btrim(terms_version), now());

    INSERT INTO public.tenant_subscriptions (tenant_id, trades, zip_codes)
    VALUES (new_tenant, '[]', CASE WHEN clean_zips IS NULL THEN NULL ELSE to_jsonb(clean_zips)::TEXT END);

    PERFORM public.municipal_update_my_subscription(new_tenant, trades);
    RETURN new_tenant;
END
$$;

INSERT INTO schema_migrations(version)
VALUES ('0032_seven_day_trial')
ON CONFLICT (version) DO NOTHING;

COMMIT;
