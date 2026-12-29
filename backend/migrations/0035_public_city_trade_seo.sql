-- Read-only, aggregate + masked data for the public city/trade SEO landing
-- pages (/texas/<city>/<trade>-leads). No new ingestion, no PII: these mirror
-- the existing public functions (0006 municipal_public_stats, 0026
-- municipal_public_preview) but filter by jurisdiction and trade so each page
-- can show its own real numbers instead of statewide totals.
--
-- Run once as neondb_owner after 0026_public_preview_fn.sql.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0026_public_preview_fn') THEN
        RAISE EXCEPTION 'Apply 0026_public_preview_fn.sql before this migration';
    END IF;
END
$$;

-- Counts for one city + one trade: active leads for that trade, how many had a
-- building permit or TDLR registration filed in the last 7 days, the city-wide
-- active total (shown as an honest fallback when a trade count is 0), and the
-- freshest sync time for that city. Returns a single row.
CREATE OR REPLACE FUNCTION municipal_public_city_trade_stats(
    p_jurisdiction TEXT,
    p_trade TEXT
)
RETURNS TABLE (
    trade_open_jobs INTEGER,
    trade_new_this_week INTEGER,
    city_open_jobs INTEGER,
    data_as_of TIMESTAMPTZ
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH trade_projects AS (
        SELECT DISTINCT l.project_id
          FROM public.trade_leads AS l
          JOIN public.projects AS p ON p.project_id = l.project_id
         WHERE l.is_active
           AND l.trade = p_trade
           AND p.jurisdiction = p_jurisdiction
    ),
    recent AS (
        SELECT DISTINCT f.project_id
          FROM public.permits_and_filings AS f
          JOIN trade_projects AS tp ON tp.project_id = f.project_id
         WHERE (f.is_building_permit OR f.source = 'TDLR_TABS')
           AND f.filed_date >= now() - interval '7 days'
    )
    SELECT
        (SELECT count(*) FROM trade_projects)::INTEGER,
        (SELECT count(*) FROM recent)::INTEGER,
        (SELECT count(DISTINCT l.project_id)
           FROM public.trade_leads AS l
           JOIN public.projects AS p ON p.project_id = l.project_id
          WHERE l.is_active AND p.jurisdiction = p_jurisdiction)::INTEGER,
        (SELECT max(f.ingested_at)
           FROM public.permits_and_filings AS f
           JOIN public.projects AS p ON p.project_id = f.project_id
          WHERE p.jurisdiction = p_jurisdiction);
$$;

REVOKE ALL ON FUNCTION municipal_public_city_trade_stats(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_public_city_trade_stats(TEXT, TEXT) TO municipal_app;

-- Masked recent projects for one city + one trade, same guards and masking as
-- municipal_public_preview (0026): $100K+ or 2,500+ sq ft, TDLR first, no GC
-- names/phones/emails/permit numbers/street addresses.
CREATE OR REPLACE FUNCTION municipal_public_city_trade_preview(
    p_jurisdiction TEXT,
    p_trade TEXT,
    max_rows INTEGER DEFAULT 5
)
RETURNS TABLE (
    project_title TEXT,
    city TEXT,
    zip_code TEXT,
    estimated_value DOUBLE PRECISION,
    sqft DOUBLE PRECISION,
    source TEXT,
    filed_date TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH ranked AS (
        SELECT coalesce(
                   nullif(btrim(sf.project_name), ''),
                   left(nullif(btrim(sf.work_description), ''), 120),
                   nullif(btrim(sf.permit_type_raw), '')
               ) AS raw_title,
               btrim(split_part(p.jurisdiction, ',', 1)) AS city,
               p.zip_code,
               p.latest_valuation_usd AS estimated_value,
               p.latest_area_sqft AS sqft,
               CASE
                   WHEN min(tl.lead_stage) = 'EARLY_TDLR_REGISTRATION' THEN 'TDLR Pre-Permit'
                   ELSE 'City Building Permit'
               END AS source,
               sf.filed_date,
               (min(tl.lead_stage) = 'EARLY_TDLR_REGISTRATION') AS is_tdlr
          FROM public.trade_leads tl
          JOIN public.projects p ON p.project_id = tl.project_id
          JOIN public.permits_and_filings sf ON sf.filing_id = p.signal_filing_id
         WHERE tl.is_active = TRUE
           AND tl.trade = p_trade
           AND p.jurisdiction = p_jurisdiction
           AND p.signal_check IS NULL
           AND sf.filed_date IS NOT NULL
           AND sf.filed_date <= now()
           AND (
               coalesce(p.latest_valuation_usd, 0) >= 100000
               OR coalesce(p.latest_area_sqft, 0) >= 2500
           )
         GROUP BY p.project_id, p.jurisdiction, p.zip_code,
                  p.latest_valuation_usd, p.latest_area_sqft,
                  sf.project_name, sf.work_description, sf.permit_type_raw, sf.filed_date
    )
    SELECT r.raw_title AS project_title,
           r.city,
           r.zip_code,
           r.estimated_value,
           r.sqft,
           r.source,
           r.filed_date
      FROM ranked r
     WHERE r.raw_title IS NOT NULL
     ORDER BY r.is_tdlr DESC,
              r.filed_date DESC,
              r.estimated_value DESC NULLS LAST,
              r.sqft DESC NULLS LAST
     LIMIT max_rows;
$$;

REVOKE ALL ON FUNCTION municipal_public_city_trade_preview(TEXT, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_public_city_trade_preview(TEXT, TEXT, INTEGER) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0035_public_city_trade_seo')
ON CONFLICT (version) DO NOTHING;

COMMIT;
