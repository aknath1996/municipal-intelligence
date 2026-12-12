BEGIN;

-- 1. Allow FREE_WEEKLY plan status (downgraded trials never get locked out; they
--    automatically transition to the Free Monday Radar).
ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_plan_status_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_status_check
    CHECK (plan_status IN ('TRIALING', 'ACTIVE', 'FREE_WEEKLY', 'PAST_DUE', 'CANCELED'));

-- 2. Update self-serve trial length from 30 days to 14 days.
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
        VALUES (clean_name, now(), 'TRIALING', now() + interval '14 days',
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

-- 3. Email-only Free Monday Radar subscribers (also receives downgraded trials).
CREATE TABLE IF NOT EXISTS radar_subscribers (
    email TEXT PRIMARY KEY,
    plan TEXT NOT NULL DEFAULT 'free_weekly',
    tenant_id UUID NULL REFERENCES tenants(tenant_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    unsubscribed_at TIMESTAMPTZ NULL
);

REVOKE ALL ON radar_subscribers FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT, UPDATE ON radar_subscribers TO municipal_ingest;

CREATE OR REPLACE FUNCTION municipal_subscribe_monday_radar(p_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    clean TEXT := lower(btrim(coalesce(p_email, '')));
BEGIN
    IF clean !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' OR char_length(clean) > 254 THEN
        RAISE EXCEPTION 'please enter a valid email address' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.radar_subscribers (email, plan, created_at, unsubscribed_at)
    VALUES (clean, 'free_weekly', now(), NULL)
    ON CONFLICT (email) DO UPDATE
      SET unsubscribed_at = NULL,
          plan = 'free_weekly';

    RETURN clean;
END
$$;

REVOKE ALL ON FUNCTION municipal_subscribe_monday_radar(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_subscribe_monday_radar(TEXT) TO municipal_app, municipal_ingest;

-- 4. Single-lead $19 unlocks (populated by Stripe checkout.session.completed webhook).
CREATE TABLE IF NOT EXISTS lead_unlocks (
    unlock_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_key TEXT NOT NULL,
    project_id TEXT NOT NULL,
    stripe_session_id TEXT UNIQUE,
    amount_cents INTEGER NOT NULL DEFAULT 1900,
    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_key, project_id)
);

REVOKE ALL ON lead_unlocks FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT, UPDATE ON lead_unlocks TO municipal_ingest;

CREATE OR REPLACE FUNCTION municipal_record_lead_unlock(
    p_user_key TEXT,
    p_project_id TEXT,
    p_stripe_session_id TEXT,
    p_amount_cents INTEGER DEFAULT 1900
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    uid UUID;
BEGIN
    INSERT INTO public.lead_unlocks (user_key, project_id, stripe_session_id, amount_cents)
    VALUES (btrim(p_user_key), btrim(p_project_id), nullif(btrim(p_stripe_session_id), ''), coalesce(p_amount_cents, 1900))
    ON CONFLICT (user_key, project_id) DO UPDATE
      SET stripe_session_id = coalesce(EXCLUDED.stripe_session_id, lead_unlocks.stripe_session_id)
    RETURNING unlock_id INTO uid;
    RETURN uid;
END
$$;

REVOKE ALL ON FUNCTION municipal_record_lead_unlock(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_record_lead_unlock(TEXT, TEXT, TEXT, INTEGER) TO municipal_app, municipal_ingest;

-- 5. Idempotency log for Monday 7:00 AM Radar emails.
CREATE TABLE IF NOT EXISTS radar_deliveries (
    recipient_email TEXT NOT NULL,
    sent_date DATE NOT NULL,
    lead_count INTEGER NOT NULL,
    provider_id TEXT,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (recipient_email, sent_date)
);

REVOKE ALL ON radar_deliveries FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT ON radar_deliveries TO municipal_ingest;

-- 6. Automated trial expiration: downgrade expired TRIALING tenants to FREE_WEEKLY,
--    enroll their member emails in radar_subscribers, and return them for notification.
CREATE OR REPLACE FUNCTION municipal_expire_trials()
RETURNS TABLE (
    tenant_id UUID,
    tenant_name TEXT,
    recipient_email TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    RETURN QUERY
    WITH expired AS (
        UPDATE public.tenants t
           SET plan_status = 'FREE_WEEKLY'
         WHERE t.plan_status = 'TRIALING'
           AND t.trial_ends_at IS NOT NULL
           AND t.trial_ends_at < now()
        RETURNING t.tenant_id, t.name
    ),
    members AS (
        SELECT e.tenant_id, e.name AS tenant_name, lower(btrim(m.external_user_id)) AS email
          FROM expired e
          JOIN public.tenant_memberships m ON m.tenant_id = e.tenant_id
         WHERE m.external_user_id LIKE '%@%'
    ),
    enrolled AS (
        INSERT INTO public.radar_subscribers (email, plan, tenant_id, created_at, unsubscribed_at)
        SELECT email, 'free_weekly', tenant_id, now(), NULL
          FROM members
        ON CONFLICT (email) DO UPDATE
          SET tenant_id = coalesce(EXCLUDED.tenant_id, radar_subscribers.tenant_id),
              unsubscribed_at = NULL
        RETURNING email
    )
    SELECT m.tenant_id, m.tenant_name, m.email AS recipient_email
      FROM members m;
END
$$;

REVOKE ALL ON FUNCTION municipal_expire_trials() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_expire_trials() TO municipal_ingest;

-- 7. Top 5 DFW commercial projects of the past 7 days for Monday 7:00 AM Radar.
CREATE OR REPLACE FUNCTION municipal_monday_radar_leads(max_leads INTEGER DEFAULT 5)
RETURNS TABLE (
    project_id TEXT,
    title TEXT,
    jurisdiction TEXT,
    value_usd DOUBLE PRECISION,
    area_sqft DOUBLE PRECISION,
    stage TEXT,
    priority INTEGER,
    trades TEXT[]
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH ranked AS (
        SELECT p.project_id,
               coalesce(
                   nullif(btrim(sf.project_name), ''),
                   left(nullif(btrim(sf.work_description), ''), 90),
                   sf.permit_type_raw,
                   p.canonical_address
               ) AS title,
               p.jurisdiction,
               p.latest_valuation_usd AS value_usd,
               p.latest_area_sqft AS area_sqft,
               min(tl.lead_stage) AS stage,
               max(tl.priority_score)::int AS priority,
               array_agg(DISTINCT tl.trade ORDER BY tl.trade) AS trades,
               sf.filed_date
          FROM public.trade_leads tl
          JOIN public.projects p ON p.project_id = tl.project_id
          LEFT JOIN public.permits_and_filings sf ON sf.filing_id = p.signal_filing_id
         WHERE tl.is_active = TRUE
           AND p.signal_check IS NULL
           AND sf.filed_date IS NOT NULL
           AND timezone('America/Chicago', now())::date - timezone('UTC', sf.filed_date)::date BETWEEN 0 AND 10
         GROUP BY p.project_id, p.jurisdiction, p.latest_valuation_usd, p.latest_area_sqft,
                  p.canonical_address, sf.project_name, sf.work_description, sf.permit_type_raw, sf.filed_date
    )
    SELECT r.project_id, r.title, r.jurisdiction, r.value_usd, r.area_sqft, r.stage, r.priority, r.trades
      FROM ranked r
     ORDER BY (r.stage = 'EARLY_TDLR_REGISTRATION') DESC,
              r.priority DESC,
              r.value_usd DESC NULLS LAST,
              r.project_id
     LIMIT max_leads;
$$;

REVOKE ALL ON FUNCTION municipal_monday_radar_leads(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_monday_radar_leads(INTEGER) TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0024_free_weekly_radar_and_unlocks')
ON CONFLICT (version) DO NOTHING;

COMMIT;
