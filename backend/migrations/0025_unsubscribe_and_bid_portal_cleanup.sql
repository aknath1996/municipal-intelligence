BEGIN;

-- Global email opt-out table respected by both Daily Digest and Free Monday Radar.
CREATE TABLE IF NOT EXISTS email_unsubscribes (
    email TEXT PRIMARY KEY,
    unsubscribed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON email_unsubscribes FROM PUBLIC, municipal_app;
GRANT SELECT, INSERT, DELETE ON email_unsubscribes TO municipal_ingest;

CREATE OR REPLACE FUNCTION municipal_unsubscribe_email(p_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    clean TEXT := lower(btrim(coalesce(p_email, '')));
BEGIN
    IF clean !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' OR char_length(clean) > 254 THEN
        RAISE EXCEPTION 'please enter a valid email address' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.email_unsubscribes (email, unsubscribed_at)
    VALUES (clean, now())
    ON CONFLICT (email) DO UPDATE
      SET unsubscribed_at = now();

    UPDATE public.radar_subscribers
       SET unsubscribed_at = now()
     WHERE email = clean;

    RETURN clean;
END
$$;

REVOKE ALL ON FUNCTION municipal_unsubscribe_email(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION municipal_unsubscribe_email(TEXT) TO municipal_app, municipal_ingest;

-- Re-subscribing explicitly to Free Monday Radar clears a prior opt-out.
CREATE OR REPLACE FUNCTION municipal_subscribe_monday_radar(p_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    clean TEXT := lower(btrim(coalesce(p_email, '')));
BEGIN
    IF clean !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' OR char_length(clean) > 254 THEN
        RAISE EXCEPTION 'please enter a valid email address' USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.email_unsubscribes WHERE email = clean;

    INSERT INTO public.radar_subscribers (email, plan, created_at, unsubscribed_at)
    VALUES (clean, 'free_weekly', now(), NULL)
    ON CONFLICT (email) DO UPDATE
      SET unsubscribed_at = NULL,
          plan = 'free_weekly';

    RETURN clean;
END
$$;

-- Exclude unsubscribed emails from the daily digest recipient list.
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
       AND NOT EXISTS (
           SELECT 1 FROM public.email_unsubscribes u
            WHERE u.email = lower(btrim(m.external_user_id))
       )
     ORDER BY t.name, m.external_user_id;
$$;

-- Clear false-positive bid_portal_url values captured before the tightened link filter.
UPDATE contractors
   SET bid_portal_url = NULL
 WHERE bid_portal_url IS NOT NULL
   AND (
       bid_portal_url ~* '(?:ach|payment|billing|invoice|free-?estimate|insights|blog|news|video|/expertise/?$|/services/?$)'
   );

INSERT INTO schema_migrations(version)
VALUES ('0025_unsubscribe_and_bid_portal_cleanup')
ON CONFLICT (version) DO NOTHING;

COMMIT;
