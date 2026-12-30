BEGIN;

-- Tracks explicit "don't remind me" for a lead at a given status.
-- Dismissed when status = 'CONTACTED'; cleared automatically if status changes
-- (the query re-checks dismissed_status = current status).
CREATE TABLE IF NOT EXISTS tenant_nudge_dismissals (
    tenant_id        UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    project_id       TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    dismissed_status TEXT NOT NULL,
    dismissed_by     TEXT,
    dismissed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, project_id)
);

REVOKE ALL ON tenant_nudge_dismissals FROM PUBLIC, municipal_app, municipal_ingest;
GRANT SELECT ON tenant_nudge_dismissals TO municipal_app;

ALTER TABLE tenant_nudge_dismissals ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_nudge_dismissals FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nudge_dismissals_member_read ON tenant_nudge_dismissals;
CREATE POLICY nudge_dismissals_member_read ON tenant_nudge_dismissals
    FOR SELECT TO municipal_app
    USING (municipal_is_tenant_member(tenant_id));

-- Idempotency log: one row per (tenant, recipient, date) prevents duplicate nudge emails.
CREATE TABLE IF NOT EXISTS nudge_deliveries (
    tenant_id       UUID NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    sent_date       DATE NOT NULL,
    lead_count      INT NOT NULL,
    provider_id     TEXT,
    sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, recipient_email, sent_date)
);

REVOKE ALL ON nudge_deliveries FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT ON nudge_deliveries TO municipal_ingest;

-- Dismiss a follow-up nudge for a job at its current status.
-- A new nudge fires again when the status changes.
CREATE OR REPLACE FUNCTION municipal_dismiss_nudge(
    p_tenant_id  UUID,
    p_project_id TEXT,
    p_status     TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_actor TEXT := public.municipal_current_user_id();
BEGIN
    IF v_actor IS NULL OR NOT public.municipal_is_tenant_member(p_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.tenant_nudge_dismissals (tenant_id, project_id, dismissed_status, dismissed_by)
    VALUES (p_tenant_id, p_project_id, p_status, v_actor)
    ON CONFLICT (tenant_id, project_id) DO UPDATE
        SET dismissed_status = EXCLUDED.dismissed_status,
            dismissed_at     = now(),
            dismissed_by     = EXCLUDED.dismissed_by;
END;
$$;

REVOKE ALL ON FUNCTION municipal_dismiss_nudge(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_dismiss_nudge(UUID, TEXT, TEXT) TO municipal_app;

-- Returns leads in CONTACTED/BIDDING that haven't been updated in p_min_days days
-- and whose nudge hasn't been dismissed at the current status.
CREATE OR REPLACE FUNCTION municipal_follow_up_nudge_leads(
    p_tenant_id UUID,
    p_min_days  INTEGER DEFAULT 3
)
RETURNS TABLE (
    project_id        TEXT,
    title             TEXT,
    address           TEXT,
    jurisdiction      TEXT,
    current_status    TEXT,
    days_since_update INTEGER,
    note              TEXT,
    contact_name      TEXT,
    record_url        TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT
        p.project_id,
        coalesce(
            nullif(btrim(sf.project_name), ''),
            left(nullif(btrim(sf.work_description), ''), 90),
            sf.permit_type_raw,
            p.canonical_address
        )                                                                                AS title,
        p.canonical_address                                                              AS address,
        p.jurisdiction,
        s.status                                                                         AS current_status,
        (timezone('America/Chicago', now())::date - s.updated_at::date)::int            AS days_since_update,
        s.note,
        coalesce(sf.contractor_raw, h.licensed_contractor_name)                         AS contact_name,
        coalesce(sf.verified_closed_source_url, h.portal_record_url, sf.source_url)    AS record_url
    FROM public.tenant_project_status s
    JOIN public.projects p ON p.project_id = s.project_id
    LEFT JOIN public.permits_and_filings sf  ON sf.filing_id = p.signal_filing_id
    LEFT JOIN public.permit_hydration h      ON h.filing_id = sf.filing_id
    LEFT JOIN public.tenant_nudge_dismissals nd
           ON nd.tenant_id = s.tenant_id
          AND nd.project_id = s.project_id
          AND nd.dismissed_status = s.status
    WHERE s.tenant_id = p_tenant_id
      AND s.status IN ('CONTACTED', 'BIDDING')
      AND (now() - s.updated_at) > (p_min_days || ' days')::interval
      AND nd.project_id IS NULL
    ORDER BY s.updated_at ASC;
$$;

REVOKE ALL ON FUNCTION municipal_follow_up_nudge_leads(UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_follow_up_nudge_leads(UUID, INTEGER) TO municipal_ingest;

-- Returns win probability for a specific (tenant, project) pair.
-- Blends 60% overall win rate + 40% trade-specific win rate.
-- Returns probability = NULL when fewer than 5 closed outcomes exist (not enough data).
CREATE OR REPLACE FUNCTION municipal_win_probability(
    p_tenant_id  UUID,
    p_project_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_project_trades TEXT[];
    v_total          INT;
    v_wins           INT;
    v_trade_total    INT := 0;
    v_trade_wins     INT := 0;
    v_probability    NUMERIC(4, 3);
BEGIN
    -- Trades for the target project
    SELECT array_agg(DISTINCT tl.trade)
    INTO v_project_trades
    FROM public.trade_leads tl
    WHERE tl.project_id = p_project_id AND tl.is_active = TRUE;

    -- Overall WON / LOST for this tenant
    SELECT COUNT(*)::INT, COUNT(*) FILTER (WHERE s.status = 'WON')::INT
    INTO v_total, v_wins
    FROM public.tenant_project_status s
    WHERE s.tenant_id = p_tenant_id
      AND s.status IN ('WON', 'LOST');

    IF v_total < 5 THEN
        RETURN jsonb_build_object('probability', NULL::NUMERIC, 'total_outcomes', v_total, 'wins', v_wins);
    END IF;

    -- Trade-specific outcomes (projects sharing at least one trade)
    IF v_project_trades IS NOT NULL THEN
        SELECT COUNT(*)::INT, COUNT(*) FILTER (WHERE s.status = 'WON')::INT
        INTO v_trade_total, v_trade_wins
        FROM public.tenant_project_status s
        JOIN public.trade_leads tl ON tl.project_id = s.project_id AND tl.is_active = TRUE
        WHERE s.tenant_id = p_tenant_id
          AND s.status IN ('WON', 'LOST')
          AND tl.trade = ANY(v_project_trades);
    END IF;

    -- Blended probability; fall back to overall rate when no trade-specific data
    v_probability := GREATEST(0.05, LEAST(0.95,
        (v_wins::NUMERIC / v_total) * 0.6
        + COALESCE(
            CASE WHEN v_trade_total > 0 THEN v_trade_wins::NUMERIC / v_trade_total ELSE NULL END,
            v_wins::NUMERIC / v_total
        ) * 0.4
    ));

    RETURN jsonb_build_object(
        'probability',     v_probability,
        'total_outcomes',  v_total,
        'wins',            v_wins
    );
END;
$$;

REVOKE ALL ON FUNCTION municipal_win_probability(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_win_probability(UUID, TEXT) TO municipal_app;
GRANT EXECUTE ON FUNCTION municipal_win_probability(UUID, TEXT) TO municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0037_nudge_and_win_probability')
ON CONFLICT (version) DO NOTHING;

COMMIT;
