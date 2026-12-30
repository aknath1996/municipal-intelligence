BEGIN;

-- Idempotency log: one row per (tenant, project) prevents duplicate hot-lead emails.
CREATE TABLE IF NOT EXISTS tenant_hot_lead_alert_log (
    tenant_id  UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    alerted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, project_id)
);

REVOKE ALL ON tenant_hot_lead_alert_log FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT ON tenant_hot_lead_alert_log TO municipal_ingest;

-- Returns new hot leads (priority >= 80, Call-first criteria, filed within 7 days)
-- that haven't been alerted yet, grouped by tenant and recipient.
-- Matches Today's "Call first" rules: MISSING_TRADE_PERMIT, clean signal_check,
-- no same-parcel permit, unworked (status = NEW), unsnoozed.
CREATE OR REPLACE FUNCTION municipal_hot_alert_leads()
RETURNS TABLE (
    tenant_id      UUID,
    tenant_name    TEXT,
    recipient_email TEXT,
    project_id     TEXT,
    title          TEXT,
    address        TEXT,
    jurisdiction   TEXT,
    value_usd      DOUBLE PRECISION,
    area_sqft      DOUBLE PRECISION,
    priority       INTEGER,
    trades         TEXT[],
    contact_name   TEXT,
    contact_phone  TEXT,
    record_url     TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH base AS (
        SELECT
            t.tenant_id,
            t.name                                                                            AS tenant_name,
            m.external_user_id                                                                AS recipient_email,
            p.project_id,
            p.canonical_address                                                               AS address,
            p.jurisdiction,
            p.latest_valuation_usd                                                            AS value_usd,
            p.latest_area_sqft                                                                AS area_sqft,
            max(tl.priority_score)::int                                                       AS priority,
            array_agg(DISTINCT tl.trade ORDER BY tl.trade)                                   AS trades,
            sf.project_name,
            sf.work_description,
            sf.permit_type_raw,
            coalesce(sf.contractor_raw, h.licensed_contractor_name)                          AS contact_name,
            c.business_phone                                                                  AS gc_phone,
            c2.business_phone                                                                 AS app_phone,
            coalesce(sf.verified_closed_source_url, h.portal_record_url, sf.source_url)      AS record_url
        FROM public.tenants t
        JOIN public.tenant_subscriptions sub  ON sub.tenant_id = t.tenant_id AND sub.is_active = TRUE
        JOIN public.tenant_memberships m      ON m.tenant_id = t.tenant_id
        JOIN public.tenant_trade_leads ttl    ON ttl.tenant_id = t.tenant_id
        JOIN public.trade_leads tl            ON tl.lead_id = ttl.lead_id
                                              AND tl.is_active = TRUE
                                              AND tl.lead_stage = 'MISSING_TRADE_PERMIT'
                                              AND tl.priority_score >= 80
                                              AND tl.same_parcel_permit IS NULL
        JOIN public.projects p               ON p.project_id = tl.project_id
                                              AND p.signal_check IS NULL
        LEFT JOIN public.tenant_project_status s
                                             ON s.tenant_id = t.tenant_id
                                            AND s.project_id = p.project_id
        LEFT JOIN public.tenant_project_snooze z
                                             ON z.tenant_id = t.tenant_id
                                            AND z.project_id = p.project_id
                                            AND z.until > timezone('America/Chicago', now())::date
        LEFT JOIN public.permits_and_filings sf  ON sf.filing_id = p.signal_filing_id
        LEFT JOIN public.permit_hydration h      ON h.filing_id = sf.filing_id
        LEFT JOIN public.contractors c           ON c.contractor_id = h.contractor_id
        LEFT JOIN LATERAL (
            SELECT business_phone FROM public.contractors
             WHERE normalized_name = btrim(regexp_replace(lower(h.applicant_company), '[^a-z0-9]+', ' ', 'g'))
               AND business_phone IS NOT NULL
             LIMIT 1
        ) c2 ON h.applicant_company IS NOT NULL
        WHERE (
            t.plan_status = 'ACTIVE'
            OR (t.plan_status = 'TRIALING' AND t.trial_ends_at IS NOT NULL AND t.trial_ends_at > now())
        )
          AND m.external_user_id LIKE '%@%'
          AND coalesce(s.status, 'NEW') = 'NEW'
          AND z.project_id IS NULL
          AND sf.filed_date IS NOT NULL
          AND timezone('America/Chicago', now())::date - timezone('UTC', sf.filed_date)::date BETWEEN 0 AND 7
          AND NOT EXISTS (
              SELECT 1 FROM public.tenant_hot_lead_alert_log al
               WHERE al.tenant_id = t.tenant_id AND al.project_id = p.project_id
          )
        GROUP BY t.tenant_id, t.name, m.external_user_id,
                 p.project_id, p.canonical_address, p.jurisdiction,
                 p.latest_valuation_usd, p.latest_area_sqft,
                 sf.project_name, sf.work_description, sf.permit_type_raw,
                 sf.contractor_raw, h.licensed_contractor_name,
                 c.business_phone, c2.business_phone,
                 sf.verified_closed_source_url, h.portal_record_url, sf.source_url
    )
    SELECT
        b.tenant_id,
        b.tenant_name,
        b.recipient_email,
        b.project_id,
        coalesce(
            nullif(btrim(b.project_name), ''),
            left(nullif(btrim(b.work_description), ''), 90),
            b.permit_type_raw,
            b.address
        )                                   AS title,
        b.address,
        b.jurisdiction,
        b.value_usd,
        b.area_sqft,
        b.priority,
        b.trades,
        b.contact_name,
        coalesce(b.gc_phone, b.app_phone)   AS contact_phone,
        b.record_url
    FROM base b
    ORDER BY b.tenant_id, b.recipient_email, b.priority DESC;
$$;

REVOKE ALL ON FUNCTION municipal_hot_alert_leads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_hot_alert_leads() TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0036_hot_lead_alerts')
ON CONFLICT (version) DO NOTHING;

COMMIT;
