-- REVIEW CANDIDATE ONLY. Do not apply to production until native PostgreSQL checks
-- and release approval. This does not alter trial, payment, or provider records.
BEGIN;
CREATE SCHEMA IF NOT EXISTS ks_existing_link_private;
REVOKE ALL ON SCHEMA ks_existing_link_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA ks_existing_link_private TO service_role;
CREATE TABLE ks_existing_link_private.control (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO ks_existing_link_private.control(singleton,enabled) VALUES(true,false);
CREATE TABLE ks_existing_link_private.attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor uuid NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 confirmed_at timestamptz NOT NULL,
 customer_id uuid,
 line_id bigint,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL CHECK(state IN ('pending','rejected','unavailable','linked','expired')),
 finished_at timestamptz
);
CREATE INDEX ks_existing_link_actor_time ON ks_existing_link_private.attempts(actor,created_at);
CREATE INDEX ks_existing_link_fingerprint_time ON ks_existing_link_private.attempts(fingerprint,created_at);
CREATE INDEX ks_existing_link_created_time ON ks_existing_link_private.attempts(created_at);
ALTER TABLE ks_existing_link_private.control ENABLE ROW LEVEL SECURITY;
ALTER TABLE ks_existing_link_private.attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA ks_existing_link_private FROM PUBLIC, anon, authenticated, service_role;

-- Privileged functions live outside exposed schemas. No grant is made to read
-- auth.users or private attempts directly. Only the backend service role may
-- execute; the HTTP route must have verified the caller's Auth JWT first.
CREATE FUNCTION ks_existing_link_private.begin_claim(p_actor uuid,p_email text,p_confirmed_at timestamptz,p_username text,p_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 c public.iptv_customers%ROWTYPE;
 l public.ks_crm_portal_links%ROWTYPE;
 attempt uuid;
 t timestamptz := clock_timestamp();
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'existing_link_role_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ks_existing_link_private.control WHERE singleton AND enabled) THEN
   RETURN jsonb_build_object('code','locked');
 END IF;
 IF p_actor IS NULL OR p_email IS NULL OR p_confirmed_at IS NULL OR p_username IS NULL OR
    p_username !~ '^[A-Za-z0-9_.-]{3,64}$' OR p_fingerprint IS NULL OR p_fingerprint !~ '^[a-f0-9]{64}$' OR
    NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_actor AND lower(btrim(u.email))=p_email AND
               u.email_confirmed_at=p_confirmed_at AND u.is_anonymous IS NOT TRUE) THEN
   RETURN jsonb_build_object('code','rejected');
 END IF;
 -- Serialize all admission decisions, including across server instances.
 PERFORM pg_advisory_xact_lock(713024119001::bigint);
 IF NOT EXISTS(SELECT 1 FROM ks_existing_link_private.control WHERE singleton AND enabled) THEN
   RETURN jsonb_build_object('code','locked');
 END IF;
 UPDATE ks_existing_link_private.attempts SET state='expired',finished_at=t
 WHERE state='pending' AND created_at < t-interval '2 minutes';
 -- Durable bounded journal. No password, raw username, payment or provider data.
 DELETE FROM ks_existing_link_private.attempts WHERE created_at < t-interval '7 days';
 IF (SELECT count(*) FROM ks_existing_link_private.attempts WHERE actor=p_actor AND created_at>=t-interval '30 minutes')>=5 OR
    (SELECT count(*) FROM ks_existing_link_private.attempts WHERE fingerprint=p_fingerprint AND created_at>=t-interval '30 minutes')>=5 OR
    (SELECT count(*) FROM ks_existing_link_private.attempts WHERE created_at>=t-interval '1 hour')>=30 THEN
   RETURN jsonb_build_object('code','limited');
 END IF;
 -- Exact username, single existing real CRM record with a verified recovery source.
 -- Sharing a playback login never overrides an established contact or portal link.
 IF (SELECT count(*) FROM public.iptv_customers WHERE username=p_username)<>1 THEN
   INSERT INTO ks_existing_link_private.attempts(actor,fingerprint,confirmed_at,state,finished_at)
   VALUES(p_actor,p_fingerprint,p_confirmed_at,'rejected',t);
   RETURN jsonb_build_object('code','rejected');
 END IF;
 SELECT * INTO c FROM public.iptv_customers WHERE username=p_username AND
   source='roomba_recovery_verified_20261127' AND trial IS FALSE AND account_status='active' AND
   payment_status IS DISTINCT FROM 'preview_test' AND expiration_at>t AND
   external_id BETWEEN 1 AND 999999999999999 AND connections_allowed BETWEEN 1 AND 32;
 IF NOT FOUND OR (nullif(btrim(c.email),'') IS NOT NULL AND lower(btrim(c.email))<>p_email)
    OR (SELECT count(*) FROM public.iptv_customers WHERE external_id=c.external_id)<>1 THEN
   INSERT INTO ks_existing_link_private.attempts(actor,fingerprint,confirmed_at,state,finished_at)
   VALUES(p_actor,p_fingerprint,p_confirmed_at,'rejected',t);
   RETURN jsonb_build_object('code','rejected');
 END IF;
 SELECT * INTO l FROM public.ks_crm_portal_links WHERE customer_id=c.id;
 IF FOUND AND (l.user_id IS DISTINCT FROM p_actor OR l.email_at_link IS DISTINCT FROM p_email OR
               l.confirmed_at_link IS DISTINCT FROM p_confirmed_at OR l.external_id IS DISTINCT FROM c.external_id) THEN
   INSERT INTO ks_existing_link_private.attempts(actor,fingerprint,confirmed_at,state,finished_at)
   VALUES(p_actor,p_fingerprint,p_confirmed_at,'rejected',t);
   RETURN jsonb_build_object('code','rejected');
 END IF;
 INSERT INTO ks_existing_link_private.attempts(actor,fingerprint,confirmed_at,customer_id,line_id,state)
 VALUES(p_actor,p_fingerprint,p_confirmed_at,c.id,c.external_id,'pending') RETURNING id INTO attempt;
 RETURN jsonb_build_object('code','reserved','attemptId',attempt,'lineId',c.external_id::text);
END;
$$;

CREATE FUNCTION ks_existing_link_private.complete_claim(p_attempt uuid,p_actor uuid,p_email text,p_confirmed_at timestamptz,p_username text,p_line text,p_expires timestamptz,p_connections integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a ks_existing_link_private.attempts%ROWTYPE;
 c public.iptv_customers%ROWTYPE;
 l public.ks_crm_portal_links%ROWTYPE;
 t timestamptz := clock_timestamp();
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'existing_link_role_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ks_existing_link_private.control WHERE singleton AND enabled) THEN RETURN jsonb_build_object('code','locked'); END IF;
 SELECT * INTO a FROM ks_existing_link_private.attempts WHERE id=p_attempt AND actor=p_actor FOR UPDATE;
 IF NOT FOUND OR a.state<>'pending' OR a.created_at<t-interval '2 minutes' OR a.confirmed_at IS DISTINCT FROM p_confirmed_at THEN
   RETURN jsonb_build_object('code','rejected');
 END IF;
 -- Revalidate current owner, line, saved record and provider result before writing
 -- one portal link. Match the administrative linking function's lock key.
 PERFORM pg_advisory_xact_lock(hashtextextended(a.customer_id::text,0));
 SELECT * INTO c FROM public.iptv_customers WHERE id=a.customer_id FOR SHARE;
 IF NOT FOUND OR c.username IS DISTINCT FROM p_username OR c.external_id IS DISTINCT FROM a.line_id OR
    c.external_id::text IS DISTINCT FROM p_line OR c.source IS DISTINCT FROM 'roomba_recovery_verified_20261127' OR
    c.trial IS DISTINCT FROM false OR c.account_status IS DISTINCT FROM 'active' OR c.payment_status='preview_test' OR
    p_expires IS NULL OR p_expires<=t OR c.expiration_at IS DISTINCT FROM p_expires OR c.connections_allowed IS DISTINCT FROM p_connections OR
    p_connections NOT BETWEEN 1 AND 32 OR (nullif(btrim(c.email),'') IS NOT NULL AND lower(btrim(c.email)) IS DISTINCT FROM p_email) OR
    (SELECT count(*) FROM public.iptv_customers WHERE username=p_username)<>1 OR
    (SELECT count(*) FROM public.iptv_customers WHERE external_id=c.external_id)<>1 OR
    NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_actor AND lower(btrim(u.email))=p_email AND
               u.email_confirmed_at=p_confirmed_at AND u.is_anonymous IS NOT TRUE) THEN
   UPDATE ks_existing_link_private.attempts SET state='rejected',finished_at=clock_timestamp() WHERE id=a.id;
   RETURN jsonb_build_object('code','rejected');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM ks_existing_link_private.control WHERE singleton AND enabled) THEN RETURN jsonb_build_object('code','locked'); END IF;
 INSERT INTO public.ks_crm_portal_links(customer_id,user_id,email_at_link,confirmed_at_link,external_id,linked_by)
 VALUES(c.id,p_actor,p_email,p_confirmed_at,c.external_id,p_actor)
 ON CONFLICT(customer_id) DO NOTHING;
 SELECT * INTO l FROM public.ks_crm_portal_links WHERE customer_id=c.id;
 IF NOT FOUND OR l.user_id IS DISTINCT FROM p_actor OR l.email_at_link IS DISTINCT FROM p_email OR
    l.confirmed_at_link IS DISTINCT FROM p_confirmed_at OR l.external_id IS DISTINCT FROM c.external_id THEN
   UPDATE ks_existing_link_private.attempts SET state='rejected',finished_at=clock_timestamp() WHERE id=a.id;
   RETURN jsonb_build_object('code','rejected');
 END IF;
 UPDATE ks_existing_link_private.attempts SET state='linked',finished_at=clock_timestamp() WHERE id=a.id;
 RETURN jsonb_build_object('code','linked');
END;
$$;

CREATE FUNCTION ks_existing_link_private.fail_claim(p_attempt uuid,p_actor uuid,p_outcome text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'existing_link_role_required'; END IF;
 IF p_outcome NOT IN ('rejected','unavailable') OR p_outcome IS NULL THEN RETURN jsonb_build_object('code','rejected'); END IF;
 UPDATE ks_existing_link_private.attempts SET state=p_outcome,finished_at=clock_timestamp()
 WHERE id=p_attempt AND actor=p_actor AND state='pending';
 RETURN jsonb_build_object('code','recorded');
END;
$$;

-- The invoker RPCs expose only fixed-result operations to the trusted server.
CREATE FUNCTION public.ks_existing_link_begin(p_actor uuid,p_email text,p_confirmed_at timestamptz,p_username text,p_fingerprint text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT ks_existing_link_private.begin_claim(p_actor,p_email,p_confirmed_at,p_username,p_fingerprint)
$$;
CREATE FUNCTION public.ks_existing_link_complete(p_attempt uuid,p_actor uuid,p_email text,p_confirmed_at timestamptz,p_username text,p_line text,p_expires timestamptz,p_connections integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT ks_existing_link_private.complete_claim(p_attempt,p_actor,p_email,p_confirmed_at,p_username,p_line,p_expires,p_connections)
$$;
CREATE FUNCTION public.ks_existing_link_fail(p_attempt uuid,p_actor uuid,p_outcome text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT ks_existing_link_private.fail_claim(p_attempt,p_actor,p_outcome)
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ks_existing_link_private FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ks_existing_link_private TO service_role;
REVOKE ALL ON FUNCTION public.ks_existing_link_begin(uuid,text,timestamptz,text,text),public.ks_existing_link_complete(uuid,uuid,text,timestamptz,text,text,timestamptz,integer),public.ks_existing_link_fail(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ks_existing_link_begin(uuid,text,timestamptz,text,text),public.ks_existing_link_complete(uuid,uuid,text,timestamptz,text,text,timestamptz,integer),public.ks_existing_link_fail(uuid,uuid,text) TO service_role;
COMMIT;
