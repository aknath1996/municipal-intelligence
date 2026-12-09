BEGIN;

-- Optional 1-line team call note per worked project (e.g. "Spoke to Sarah,
-- sending plans Thursday"); surfaces automatically in Follow up 3 days later.
ALTER TABLE tenant_project_status
    ADD COLUMN IF NOT EXISTS note TEXT;

CREATE OR REPLACE FUNCTION municipal_set_project_note(
    target_tenant_id UUID,
    target_project_id TEXT,
    new_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor TEXT := public.municipal_current_user_id();
    cleaned TEXT := NULLIF(btrim(coalesce(new_note, '')), '');
BEGIN
    IF actor IS NULL OR NOT public.municipal_is_tenant_member(target_tenant_id) THEN
        RAISE EXCEPTION 'not a member of this tenant' USING ERRCODE = '42501';
    END IF;

    IF cleaned IS NOT NULL AND char_length(cleaned) > 300 THEN
        RAISE EXCEPTION 'note must be 300 characters or fewer' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tenant_trade_leads AS link
        JOIN public.trade_leads AS lead ON lead.lead_id = link.lead_id
        WHERE link.tenant_id = target_tenant_id
          AND lead.project_id = target_project_id
    ) THEN
        RAISE EXCEPTION 'job is not assigned to this tenant' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.tenant_project_status (tenant_id, project_id, status, note, updated_by)
    VALUES (target_tenant_id, target_project_id, 'SAVED', cleaned, actor)
    ON CONFLICT (tenant_id, project_id) DO UPDATE
        SET note = EXCLUDED.note, updated_by = EXCLUDED.updated_by;
END
$$;

REVOKE ALL ON FUNCTION municipal_set_project_note(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_set_project_note(UUID, TEXT, TEXT) TO municipal_app;

INSERT INTO schema_migrations(version)
VALUES ('0022_call_notes')
ON CONFLICT (version) DO NOTHING;

COMMIT;
