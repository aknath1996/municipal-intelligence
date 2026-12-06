BEGIN;

-- SMALL (< $100K), CORE ($100K-$3M), LARGE ($3M-$25M), MEGA ($25M+): stated
-- value, else area x $100/sq ft (engine/permit_joiner.py size_band).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS size_band TEXT;

-- How the company introduces itself in call openers, written by the company.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS outreach_profile TEXT;

CREATE OR REPLACE FUNCTION municipal_set_my_outreach_profile(target_tenant_id UUID, profile TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF public.municipal_current_user_id() IS NULL OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;
    IF length(coalesce(profile, '')) > 300 THEN
        RAISE EXCEPTION 'company introduction must be 300 characters or fewer' USING ERRCODE = '22023';
    END IF;
    UPDATE public.tenants
       SET outreach_profile = nullif(btrim(profile), '')
     WHERE tenant_id = target_tenant_id;
END
$$;

REVOKE ALL ON FUNCTION municipal_set_my_outreach_profile(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_set_my_outreach_profile(UUID, TEXT) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0013_size_band_and_outreach_profile')
ON CONFLICT (version) DO NOTHING;

COMMIT;
