BEGIN;

-- Allows the RLS-protected app role (`municipal_app`) to persist an on-demand
-- Accela lookup for a single permit assigned to the signed-in tenant without
-- granting raw INSERT/UPDATE on shared tables.
CREATE OR REPLACE FUNCTION municipal_save_permit_hydration(
    target_tenant_id UUID,
    target_project_id TEXT,
    target_filing_id TEXT,
    p_portal_family TEXT,
    p_portal_record_url TEXT,
    p_portal_status TEXT,
    p_licensed_contractor_name TEXT,
    p_licensed_contractor_role TEXT,
    p_licensed_contractor_license TEXT,
    p_applicant_company TEXT,
    p_new_signal_check TEXT,
    p_last_error TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor TEXT := public.municipal_current_user_id();
    norm_name TEXT;
    cid TEXT := NULL;
BEGIN
    IF actor IS NULL OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tenant_trade_leads AS link
        JOIN public.trade_leads AS lead ON lead.lead_id = link.lead_id
        JOIN public.projects AS proj ON proj.project_id = lead.project_id
        WHERE link.tenant_id = target_tenant_id
          AND lead.project_id = target_project_id
          AND proj.signal_filing_id = target_filing_id
    ) THEN
        RAISE EXCEPTION 'permit is not assigned to this tenant' USING ERRCODE = '42501';
    END IF;

    IF p_licensed_contractor_name IS NOT NULL AND btrim(p_licensed_contractor_name) <> '' THEN
        norm_name := btrim(regexp_replace(lower(p_licensed_contractor_name), '[^a-z0-9]+', ' ', 'g'));
        IF p_licensed_contractor_license IS NOT NULL AND btrim(p_licensed_contractor_license) <> '' THEN
            cid := norm_name || '|' || upper(btrim(p_licensed_contractor_license));
        ELSE
            cid := norm_name;
        END IF;

        INSERT INTO public.contractors (
            contractor_id, company_name, normalized_name, license_number, license_type, source, updated_at
        )
        VALUES (
            cid,
            btrim(p_licensed_contractor_name),
            norm_name,
            NULLIF(upper(btrim(p_licensed_contractor_license)), ''),
            NULLIF(btrim(p_licensed_contractor_role), ''),
            p_portal_family,
            now()
        )
        ON CONFLICT (contractor_id) DO UPDATE
            SET company_name = EXCLUDED.company_name,
                license_type = COALESCE(EXCLUDED.license_type, public.contractors.license_type),
                updated_at = now();
    END IF;

    INSERT INTO public.permit_hydration (
        filing_id, portal_family, portal_record_url, portal_status,
        licensed_contractor_name, licensed_contractor_role, licensed_contractor_license,
        applicant_company, contractor_id, hydrated_at, last_error
    )
    VALUES (
        target_filing_id, p_portal_family, p_portal_record_url, p_portal_status,
        NULLIF(btrim(p_licensed_contractor_name), ''),
        NULLIF(btrim(p_licensed_contractor_role), ''),
        NULLIF(upper(btrim(p_licensed_contractor_license)), ''),
        NULLIF(btrim(p_applicant_company), ''),
        cid, now(), p_last_error
    )
    ON CONFLICT (filing_id) DO UPDATE
        SET portal_family = EXCLUDED.portal_family,
            portal_record_url = COALESCE(EXCLUDED.portal_record_url, public.permit_hydration.portal_record_url),
            portal_status = COALESCE(EXCLUDED.portal_status, public.permit_hydration.portal_status),
            licensed_contractor_name = COALESCE(EXCLUDED.licensed_contractor_name, public.permit_hydration.licensed_contractor_name),
            licensed_contractor_role = COALESCE(EXCLUDED.licensed_contractor_role, public.permit_hydration.licensed_contractor_role),
            licensed_contractor_license = COALESCE(EXCLUDED.licensed_contractor_license, public.permit_hydration.licensed_contractor_license),
            applicant_company = COALESCE(EXCLUDED.applicant_company, public.permit_hydration.applicant_company),
            contractor_id = COALESCE(EXCLUDED.contractor_id, public.permit_hydration.contractor_id),
            hydrated_at = now(),
            last_error = EXCLUDED.last_error;

    IF p_last_error IS NULL THEN
        UPDATE public.projects
           SET contractor_raw = COALESCE(contractor_raw, NULLIF(btrim(p_licensed_contractor_name), '')),
               signal_check = CASE
                   WHEN p_new_signal_check = '__CLEAR__' THEN NULL
                   WHEN p_new_signal_check IS NOT NULL THEN p_new_signal_check
                   ELSE signal_check
               END,
               updated_at = now()
         WHERE project_id = target_project_id
           AND signal_filing_id = target_filing_id;

        IF p_new_signal_check = 'CLOSED' THEN
            UPDATE public.trade_leads
               SET is_active = FALSE, updated_at = now()
             WHERE project_id = target_project_id;
        END IF;
    END IF;
END
$$;

REVOKE ALL ON FUNCTION municipal_save_permit_hydration(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_save_permit_hydration(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0018_on_demand_hydration_fn')
ON CONFLICT (version) DO NOTHING;

COMMIT;
