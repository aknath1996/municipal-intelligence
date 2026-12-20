BEGIN;

-- 1. Stripe subscription tracking on tenants (supports $79/mo self-serve checkout & portal).
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_tenants_stripe_customer_id
    ON tenants (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

CREATE OR REPLACE FUNCTION municipal_sync_tenant_billing(
    p_tenant_id UUID,
    p_plan_status TEXT,
    p_stripe_customer_id TEXT DEFAULT NULL,
    p_stripe_subscription_id TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF p_plan_status NOT IN ('TRIALING', 'ACTIVE', 'FREE_WEEKLY', 'PAST_DUE', 'CANCELED') THEN
        RAISE EXCEPTION 'invalid plan_status: %', p_plan_status USING ERRCODE = '22023';
    END IF;

    UPDATE public.tenants
       SET plan_status = p_plan_status,
           stripe_customer_id = COALESCE(NULLIF(btrim(p_stripe_customer_id), ''), stripe_customer_id),
           stripe_subscription_id = COALESCE(NULLIF(btrim(p_stripe_subscription_id), ''), stripe_subscription_id)
     WHERE tenant_id = p_tenant_id;
END
$$;

REVOKE ALL ON FUNCTION municipal_sync_tenant_billing(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_sync_tenant_billing(UUID, TEXT, TEXT, TEXT) TO municipal_app, municipal_ingest;

CREATE OR REPLACE FUNCTION municipal_sync_tenant_billing_by_customer(
    p_stripe_customer_id TEXT,
    p_plan_status TEXT,
    p_stripe_subscription_id TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF p_plan_status NOT IN ('TRIALING', 'ACTIVE', 'FREE_WEEKLY', 'PAST_DUE', 'CANCELED') THEN
        RAISE EXCEPTION 'invalid plan_status: %', p_plan_status USING ERRCODE = '22023';
    END IF;

    UPDATE public.tenants
       SET plan_status = p_plan_status,
           stripe_subscription_id = COALESCE(NULLIF(btrim(p_stripe_subscription_id), ''), stripe_subscription_id)
     WHERE stripe_customer_id = NULLIF(btrim(p_stripe_customer_id), '');
END
$$;

REVOKE ALL ON FUNCTION municipal_sync_tenant_billing_by_customer(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_sync_tenant_billing_by_customer(TEXT, TEXT, TEXT) TO municipal_app, municipal_ingest;

-- 2. Optional contractor bid / quote dollar value per worked project (drives Executive ROI funnel).
ALTER TABLE tenant_project_status
    ADD COLUMN IF NOT EXISTS bid_value_usd NUMERIC(12, 2) NULL;

CREATE OR REPLACE FUNCTION municipal_set_project_bid_value(
    target_tenant_id UUID,
    target_project_id TEXT,
    new_bid_value NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor TEXT := public.municipal_current_user_id();
BEGIN
    IF actor IS NULL OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    IF new_bid_value IS NOT NULL AND (new_bid_value < 0 OR new_bid_value > 999999999) THEN
        RAISE EXCEPTION 'bid value must be between 0 and 999,999,999' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tenant_trade_leads AS link
        JOIN public.trade_leads AS lead ON lead.lead_id = link.lead_id
        WHERE link.tenant_id = target_tenant_id
          AND lead.project_id = target_project_id
    ) THEN
        RAISE EXCEPTION 'job is not assigned to this tenant' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.tenant_project_status (tenant_id, project_id, status, bid_value_usd, updated_by)
    VALUES (target_tenant_id, target_project_id, 'BIDDING', new_bid_value, actor)
    ON CONFLICT (tenant_id, project_id) DO UPDATE
        SET bid_value_usd = EXCLUDED.bid_value_usd, updated_by = EXCLUDED.updated_by;
END
$$;

REVOKE ALL ON FUNCTION municipal_set_project_bid_value(UUID, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_set_project_bid_value(UUID, TEXT, NUMERIC) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0027_stripe_billing_and_bid_value')
ON CONFLICT (version) DO NOTHING;

COMMIT;
