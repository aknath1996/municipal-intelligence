BEGIN;

-- Business-only bid-desk and estimator contact details cached per contractor.
-- Populated by `enrich-contractors` from the company's own verified website
-- (bids@, estimating@, subcontractor/bidding page) or a domain-matched, verified
-- B2B work-email lookup (Hunter/Apollo when configured).
ALTER TABLE contractors
    ADD COLUMN IF NOT EXISTS estimating_email TEXT,
    ADD COLUMN IF NOT EXISTS estimating_phone TEXT,
    ADD COLUMN IF NOT EXISTS estimator_name TEXT,
    ADD COLUMN IF NOT EXISTS estimator_title TEXT,
    ADD COLUMN IF NOT EXISTS bid_portal_url TEXT,
    ADD COLUMN IF NOT EXISTS bid_desk_source TEXT,
    ADD COLUMN IF NOT EXISTS bid_desk_enriched_at TIMESTAMPTZ;

-- Recreate municipal_tenant_digest_leads to:
--   1. Put Early Bid Window (TDLR pre-permit registrations) FIRST ahead of issued permits.
--   2. Return verified bid-desk/estimator contact fields (email, estimator name, bid portal)
--      for GCs, applicants, and TDLR design firms.
DROP FUNCTION IF EXISTS municipal_tenant_digest_leads(UUID, INTEGER, INTEGER);

CREATE FUNCTION municipal_tenant_digest_leads(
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
    contact_email TEXT,
    estimator_name TEXT,
    bid_portal_url TEXT,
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
               coalesce(c_gc.estimating_phone, c_gc.business_phone) AS gc_phone,
               c_gc.estimating_email AS gc_email,
               c_gc.estimator_name AS gc_estimator,
               c_gc.bid_portal_url AS gc_bid_portal,
               coalesce(c_app.estimating_phone, c_app.business_phone) AS app_phone,
               c_app.estimating_email AS app_email,
               c_app.estimator_name AS app_estimator,
               c_app.bid_portal_url AS app_bid_portal,
               coalesce(c_df.estimating_phone, c_df.business_phone) AS df_phone,
               c_df.estimating_email AS df_email,
               c_df.estimator_name AS df_estimator,
               c_df.bid_portal_url AS df_bid_portal,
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
              SELECT business_phone, estimating_phone, estimating_email, estimator_name, bid_portal_url
                FROM public.contractors
               WHERE normalized_name = btrim(regexp_replace(lower(h.applicant_company), '[^a-z0-9]+', ' ', 'g'))
                 AND (business_phone IS NOT NULL OR estimating_email IS NOT NULL OR bid_portal_url IS NOT NULL)
               LIMIT 1
          ) c_app ON h.applicant_company IS NOT NULL
          LEFT JOIN LATERAL (
              SELECT business_phone, estimating_phone, estimating_email, estimator_name, bid_portal_url
                FROM public.contractors
               WHERE normalized_name = btrim(regexp_replace(lower(sf.tdlr_parties ->> 'design_firm'), '[^a-z0-9]+', ' ', 'g'))
                 AND (business_phone IS NOT NULL OR estimating_email IS NOT NULL OR bid_portal_url IS NOT NULL)
               LIMIT 1
          ) c_df ON (sf.tdlr_parties ->> 'design_firm') IS NOT NULL
         WHERE ttl.tenant_id = target_tenant_id
           AND coalesce(s.status, 'NEW') = 'NEW'
           AND z.project_id IS NULL
           AND p.signal_check IS NULL
         GROUP BY p.project_id, p.canonical_address, p.jurisdiction, p.latest_valuation_usd,
                  p.latest_area_sqft, p.signal_check, sf.project_name, sf.work_description,
                  sf.permit_type_raw, sf.filed_date, sf.contractor_raw, h.licensed_contractor_name,
                  h.applicant_company, sf.tdlr_parties ->> 'design_firm', sf.tdlr_parties ->> 'owner',
                  c_gc.estimating_phone, c_gc.business_phone, c_gc.estimating_email, c_gc.estimator_name, c_gc.bid_portal_url,
                  c_app.estimating_phone, c_app.business_phone, c_app.estimating_email, c_app.estimator_name, c_app.bid_portal_url,
                  c_df.estimating_phone, c_df.business_phone, c_df.estimating_email, c_df.estimator_name, c_df.bid_portal_url,
                  sf.verified_closed_source_url, h.portal_record_url, sf.source_url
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
               CASE WHEN b.tdlr_design_firm IS NOT NULL THEN b.df_phone ELSE NULL END AS contact_phone,
               CASE WHEN b.tdlr_design_firm IS NOT NULL THEN b.df_email ELSE NULL END AS contact_email,
               CASE WHEN b.tdlr_design_firm IS NOT NULL THEN b.df_estimator ELSE NULL END AS estimator_name,
               CASE WHEN b.tdlr_design_firm IS NOT NULL THEN b.df_bid_portal ELSE NULL END AS bid_portal_url,
               b.record_url
          FROM base b
         WHERE b.stage = 'EARLY_TDLR_REGISTRATION'
         ORDER BY b.priority DESC, b.value_usd DESC NULLS LAST, b.project_id
         LIMIT max_early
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
               CASE WHEN b.gc_name IS NOT NULL THEN b.gc_email
                    WHEN b.applicant_company IS NOT NULL THEN b.app_email
                    ELSE NULL END AS contact_email,
               CASE WHEN b.gc_name IS NOT NULL THEN b.gc_estimator
                    WHEN b.applicant_company IS NOT NULL THEN b.app_estimator
                    ELSE NULL END AS estimator_name,
               CASE WHEN b.gc_name IS NOT NULL THEN b.gc_bid_portal
                    WHEN b.applicant_company IS NOT NULL THEN b.app_bid_portal
                    ELSE NULL END AS bid_portal_url,
               b.record_url
          FROM base b
         WHERE b.stage = 'MISSING_TRADE_PERMIT'
           AND NOT b.same_parcel_flag
           AND b.filed_date IS NOT NULL
           AND timezone('America/Chicago', now())::date - timezone('UTC', b.filed_date)::date BETWEEN 0 AND 45
         ORDER BY b.priority DESC, b.value_usd DESC NULLS LAST, b.project_id
         LIMIT max_call
    )
    SELECT * FROM early_leads
    UNION ALL
    SELECT * FROM call_leads;
$$;

REVOKE ALL ON FUNCTION municipal_tenant_digest_leads(UUID, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_tenant_digest_leads(UUID, INTEGER, INTEGER) TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0023_contractor_bid_desk_and_digest_order')
ON CONFLICT (version) DO NOTHING;

COMMIT;
