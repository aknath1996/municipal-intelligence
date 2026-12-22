-- MinLane: Customer-controlled, time-limited Support Access Grants + Admin Support Helpers
-- Run as neondb_owner in Neon SQL Editor.

CREATE TABLE IF NOT EXISTS minlane_support_grants (
  grant_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NULL,
  user_email  TEXT NOT NULL,
  grant_token TEXT NOT NULL UNIQUE,
  reason      TEXT NOT NULL DEFAULT '',
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_minlane_support_grants_email
  ON minlane_support_grants (user_email, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON minlane_support_grants TO municipal_app;

-- SECURITY DEFINER helpers callable only from Next.js /api/admin/* routes gated strictly to admin@minlane.com.
CREATE OR REPLACE FUNCTION municipal_admin_list_tenants()
RETURNS TABLE (
  tenant_id UUID,
  company_name TEXT,
  plan_status TEXT,
  trial_ends_at TIMESTAMPTZ,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.tenant_id,
         t.company_name,
         coalesce(t.plan_status, 'TRIAL') AS plan_status,
         t.trial_ends_at,
         t.stripe_customer_id,
         t.stripe_subscription_id,
         t.created_at
    FROM tenants t
   ORDER BY t.created_at DESC
   LIMIT 250;
$$;

CREATE OR REPLACE FUNCTION municipal_admin_update_tenant_plan(
  p_tenant_id UUID,
  p_action TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_action = 'activate' THEN
    UPDATE tenants SET plan_status = 'ACTIVE', updated_at = now() WHERE tenant_id = p_tenant_id;
  ELSIF p_action = 'extend_trial' THEN
    UPDATE tenants
       SET plan_status = CASE WHEN plan_status = 'ACTIVE' THEN 'ACTIVE' ELSE 'TRIAL' END,
           trial_ends_at = GREATEST(coalesce(trial_ends_at, now()), now()) + interval '7 days',
           updated_at = now()
     WHERE tenant_id = p_tenant_id;
  ELSIF p_action = 'downgrade' THEN
    UPDATE tenants
       SET plan_status = 'FREE_WEEKLY',
           stripe_subscription_id = NULL,
           updated_at = now()
     WHERE tenant_id = p_tenant_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION municipal_admin_inspect_tenant(p_tenant_id UUID)
RETURNS TABLE (
  tenant_id UUID,
  company_name TEXT,
  plan_status TEXT,
  trial_ends_at TIMESTAMPTZ,
  stripe_customer_id TEXT,
  trades TEXT[],
  cities TEXT[],
  saved_count BIGINT,
  contacted_count BIGINT,
  bidding_count BIGINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.tenant_id,
         t.company_name,
         coalesce(t.plan_status, 'TRIAL') AS plan_status,
         t.trial_ends_at,
         t.stripe_customer_id,
         coalesce(array(SELECT DISTINCT ts.trade FROM tenant_subscriptions ts WHERE ts.tenant_id = t.tenant_id), ARRAY[]::text[]) AS trades,
         coalesce(array(SELECT DISTINCT ts.jurisdiction FROM tenant_subscriptions ts WHERE ts.tenant_id = t.tenant_id AND ts.jurisdiction IS NOT NULL), ARRAY[]::text[]) AS cities,
         (SELECT count(*) FROM tenant_project_status s WHERE s.tenant_id = t.tenant_id AND s.status = 'SAVED') AS saved_count,
         (SELECT count(*) FROM tenant_project_status s WHERE s.tenant_id = t.tenant_id AND s.status = 'CONTACTED') AS contacted_count,
         (SELECT count(*) FROM tenant_project_status s WHERE s.tenant_id = t.tenant_id AND s.status = 'BIDDING') AS bidding_count
    FROM tenants t
   WHERE t.tenant_id = p_tenant_id
   LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION municipal_admin_list_tenants() TO municipal_app;
GRANT EXECUTE ON FUNCTION municipal_admin_update_tenant_plan(UUID, TEXT) TO municipal_app;
GRANT EXECUTE ON FUNCTION municipal_admin_inspect_tenant(UUID) TO municipal_app;
