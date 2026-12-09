BEGIN;

-- Idempotency log for the 7:00 AM Daily Digest email: guarantees at most one
-- email per (tenant, recipient, DFW calendar date).
CREATE TABLE IF NOT EXISTS digest_deliveries (
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    sent_date DATE NOT NULL,
    lead_count INTEGER NOT NULL,
    provider_id TEXT,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, recipient_email, sent_date)
);

REVOKE ALL ON digest_deliveries FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT ON digest_deliveries TO municipal_ingest;

-- Returns active/trialing tenant member emails eligible for the daily digest.
CREATE OR REPLACE FUNCTION municipal_digest_recipients()
RETURNS TABLE (
    tenant_id UUID,
    tenant_name TEXT,
    recipient_email TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT t.tenant_id, t.name AS tenant_name, m.external_user_id AS recipient_email
      FROM public.tenants t
      JOIN public.tenant_subscriptions s ON s.tenant_id = t.tenant_id AND s.is_active = TRUE
      JOIN public.tenant_memberships m ON m.tenant_id = t.tenant_id
     WHERE (
         t.plan_status = 'ACTIVE'
         OR (t.plan_status = 'TRIALING' AND t.trial_ends_at IS NOT NULL AND t.trial_ends_at > now())
     )
       AND m.external_user_id LIKE '%@%'
     ORDER BY t.name, m.external_user_id;
$$;

-- Returns a tenant's top unworked, unsnoozed Call-today and Early-TDLR leads
-- for the 7:00 AM Daily Digest, using the same integrity rules as Today.
CREATE OR REPLACE FUNCTION municipal_tenant_digest_leads(
    target_tenant_id UUID,
    max_call INTEGER DEFAULT 5,
    max_early INTEGER DEFAULT 3
)
RETURNS TABLE (
    bucket TEXT,
    project_id TEXT,
    title TEXT,
    address TEXT,
    jurisdiction TEXT,
    value_usd DOUBLE PRECISION,
    area_sqft DOUBLE PRECISION,
    priority INTEGER,
    trades TEXT[],
    contact_name TEXT,
    contact_role TEXT,
    contact_phone TEXT,
    record_url TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH base AS (
        SELECT p.project_id,
               p.canonical_address AS address,
               p.jurisdiction,
               p.latest_valuation_usd AS value_usd,
               p.latest_area_sqft AS area_sqft,
               p.signal_check,
               max(tl.priority_score)::int AS priority,
               min(tl.lead_stage) AS stage,
               bool_or(tl.same_parcel_permit IS NOT NULL) AS same_parcel_flag,
               array_agg(DISTINCT tl.trade ORDER BY tl.trade) AS trades,
               sf.project_name,
               sf.work_description,
               sf.permit_type_raw,
               sf.filed_date,
               coalesce(sf.contractor_raw, h.licensed_contractor_name) AS gc_name,
               h.applicant_company,
               sf.tdlr_parties ->> 'design_firm' AS tdlr_design_firm,
               sf.tdlr_parties ->> 'owner' AS tdlr_owner,
               c_gc.business_phone AS gc_phone,
               c_app.business_phone AS app_phone,
               coalesce(sf.verified_closed_source_url, h.portal_record_url, sf.source_url) AS record_url
          FROM public.tenant_trade_leads ttl
          JOIN public.trade_leads tl ON tl.lead_id = ttl.lead_id AND tl.is_active = TRUE
          JOIN public.projects p ON p.project_id = tl.project_id
          LEFT JOIN public.tenant_project_status s
            ON s.tenant_id = target_tenant_id AND s.project_id = p.project_id
          LEFT JOIN public.tenant_project_snooze z
            ON z.tenant_id = target_tenant_id AND z.project_id = p.project_id
           AND z.until > timezone('America/Chicago', now())::date
          LEFT JOIN public.permits_and_filings sf ON sf.filing_id = p.signal_filing_id
          LEFT JOIN public.permit_hydration h ON h.filing_id = sf.filing_id
          LEFT JOIN public.contractors c_gc ON c_gc.contractor_id = h.contractor_id
          LEFT JOIN LATERAL (
              SELECT business_phone FROM public.contractors
               WHERE normalized_name = btrim(regexp_replace(lower(h.applicant_company), '[^a-z0-9]+', ' ', 'g'))
                 AND business_phone IS NOT NULL
               LIMIT 1
          ) c_app ON h.applicant_company IS NOT NULL
         WHERE ttl.tenant_id = target_tenant_id
           AND coalesce(s.status, 'NEW') = 'NEW'
           AND z.project_id IS NULL
           AND p.signal_check IS NULL
         GROUP BY p.project_id, p.canonical_address, p.jurisdiction, p.latest_valuation_usd,
                  p.latest_area_sqft, p.signal_check, sf.project_name, sf.work_description,
                  sf.permit_type_raw, sf.filed_date, sf.contractor_raw, h.licensed_contractor_name,
                  h.applicant_company, sf.tdlr_parties ->> 'design_firm', sf.tdlr_parties ->> 'owner', c_gc.business_phone, c_app.business_phone,
                  sf.verified_closed_source_url, h.portal_record_url, sf.source_url
    ),
    call_leads AS (
        SELECT 'call'::text AS bucket,
               b.project_id,
               coalesce(nullif(btrim(b.project_name), ''), left(nullif(btrim(b.work_description), ''), 90), b.permit_type_raw, b.address) AS title,
               b.address,
               b.jurisdiction,
               b.value_usd,
               b.area_sqft,
               b.priority,
               b.trades,
               coalesce(b.gc_name, b.applicant_company) AS contact_name,
               CASE WHEN b.gc_name IS NOT NULL THEN 'Building contractor'
                    WHEN b.applicant_company IS NOT NULL THEN 'Applicant on permit'
                    ELSE NULL END AS contact_role,
               CASE WHEN b.gc_name IS NOT NULL THEN b.gc_phone
                    WHEN b.applicant_company IS NOT NULL THEN b.app_phone
                    ELSE NULL END AS contact_phone,
               b.record_url
          FROM base b
         WHERE b.stage = 'MISSING_TRADE_PERMIT'
           AND NOT b.same_parcel_flag
           AND b.filed_date IS NOT NULL
           AND timezone('America/Chicago', now())::date - timezone('UTC', b.filed_date)::date BETWEEN 0 AND 45
         ORDER BY b.priority DESC, b.value_usd DESC NULLS LAST, b.project_id
         LIMIT max_call
    ),
    early_leads AS (
        SELECT 'early'::text AS bucket,
               b.project_id,
               coalesce(nullif(btrim(b.project_name), ''), b.address) AS title,
               b.address,
               b.jurisdiction,
               b.value_usd,
               b.area_sqft,
               b.priority,
               b.trades,
               coalesce(b.tdlr_design_firm, b.tdlr_owner) AS contact_name,
               CASE WHEN b.tdlr_design_firm IS NOT NULL THEN 'Design firm'
                    WHEN b.tdlr_owner IS NOT NULL THEN 'Owner'
                    ELSE NULL END AS contact_role,
               NULL::text AS contact_phone,
               b.record_url
          FROM base b
         WHERE b.stage = 'EARLY_TDLR_REGISTRATION'
         ORDER BY b.priority DESC, b.value_usd DESC NULLS LAST, b.project_id
         LIMIT max_early
    )
    SELECT * FROM call_leads
    UNION ALL
    SELECT * FROM early_leads;
$$;

REVOKE ALL ON FUNCTION municipal_digest_recipients() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_digest_recipients() TO municipal_ingest;

REVOKE ALL ON FUNCTION municipal_tenant_digest_leads(UUID, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_tenant_digest_leads(UUID, INTEGER, INTEGER) TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0021_daily_digest_fn')
ON CONFLICT (version) DO NOTHING;

COMMIT;
