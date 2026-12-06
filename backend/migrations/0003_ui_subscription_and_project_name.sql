-- UI support: TDLR project names and self-service subscription updates.
-- Run once as neondb_owner after 0002_tenant_subscriptions_and_lead_stage.sql.
--
-- municipal_app stays read-only on every table. Members change their
-- tenant's trades only through municipal_update_my_subscription(), a
-- SECURITY DEFINER function that verifies membership from the
-- transaction-local app.current_user_id and resyncs that tenant's lead links.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM schema_migrations WHERE version = '0002_tenant_subscriptions_and_lead_stage'
    ) THEN
        RAISE EXCEPTION 'Apply 0002_tenant_subscriptions_and_lead_stage.sql before this migration';
    END IF;
END
$$;

ALTER TABLE permits_and_filings ADD COLUMN IF NOT EXISTS project_name TEXT NULL;

CREATE OR REPLACE FUNCTION municipal_update_my_subscription(
    target_tenant_id UUID,
    new_trades TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    allowed CONSTANT TEXT[] := ARRAY['COMMERCIAL_HVAC', 'ELECTRICAL_UPGRADE', 'PLUMBING'];
    clean_trades TEXT[];
    sub public.tenant_subscriptions%ROWTYPE;
    assigned INTEGER;
BEGIN
    IF public.municipal_current_user_id() IS NULL
       OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    SELECT array_agg(DISTINCT t ORDER BY t) INTO clean_trades FROM unnest(new_trades) AS t;
    IF clean_trades IS NULL OR NOT clean_trades <@ allowed THEN
        RAISE EXCEPTION 'trades must be a non-empty subset of %', allowed USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.tenant_subscriptions (tenant_id, trades)
    VALUES (target_tenant_id, to_jsonb(clean_trades)::TEXT)
    ON CONFLICT (tenant_id) DO UPDATE
        SET trades = EXCLUDED.trades, is_active = TRUE, updated_at = now()
    RETURNING * INTO sub;

    -- Same matching rule as MetroRepository.assign_leads_to_tenants().
    WITH desired AS (
        SELECT lead.lead_id
        FROM public.trade_leads AS lead
        JOIN public.projects AS project ON project.project_id = lead.project_id
        WHERE lead.is_active
          AND lead.trade = ANY (clean_trades)
          AND lead.priority_score >= sub.min_priority
          AND (sub.zip_codes IS NULL OR sub.zip_codes::jsonb ? project.zip_code)
    ),
    removed AS (
        DELETE FROM public.tenant_trade_leads AS link
        USING public.trade_leads AS lead
        WHERE link.tenant_id = target_tenant_id
          AND lead.lead_id = link.lead_id
          AND lead.is_active
          AND link.lead_id NOT IN (SELECT lead_id FROM desired)
    ),
    added AS (
        INSERT INTO public.tenant_trade_leads (tenant_id, lead_id)
        SELECT target_tenant_id, lead_id FROM desired
        ON CONFLICT DO NOTHING
    )
    SELECT count(*) INTO assigned FROM desired;
    RETURN assigned;
END
$$;

REVOKE ALL ON FUNCTION municipal_update_my_subscription(UUID, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_update_my_subscription(UUID, TEXT[]) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0003_ui_subscription_and_project_name')
ON CONFLICT (version) DO NOTHING;

COMMIT;
