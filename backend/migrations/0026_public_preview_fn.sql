BEGIN;

-- Masked public preview of the 3 most recent active commercial DFW projects
-- ($100K+ or 2,500+ sq ft), prioritizing TDLR Pre-Permit filings first.
-- Strictly omits GC names, phones, emails, permit numbers, and street addresses.
CREATE OR REPLACE FUNCTION municipal_public_preview(max_rows INTEGER DEFAULT 3)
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

REVOKE ALL ON FUNCTION municipal_public_preview(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_public_preview(INTEGER) TO municipal_app, municipal_ingest;

INSERT INTO schema_migrations(version)
VALUES ('0026_public_preview_fn')
ON CONFLICT (version) DO NOTHING;

COMMIT;
