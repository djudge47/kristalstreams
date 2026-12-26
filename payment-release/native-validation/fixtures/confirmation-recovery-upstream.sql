-- Read-only production function definitions captured for disposable local rehearsal; no production data.
CREATE OR REPLACE FUNCTION public.ks_finish_live_confirmation(p_session text, p_email_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o public.ks_live_confirmation_outbox%rowtype;
begin
 if p_email_id is null or p_email_id !~ '^[A-Za-z0-9_-]{1,200}$' then raise exception 'invalid_email_receipt';end if;
 select * into o from public.ks_live_confirmation_outbox where checkout_session_id=p_session for update;
 if not found or o.first_attempt_at is null then raise exception 'confirmation_not_prepared';end if;
 if o.sent_at is not null then if o.provider_email_id is distinct from p_email_id then raise exception 'confirmation_receipt_conflict';end if;
 else update public.ks_live_confirmation_outbox set sent_at=clock_timestamp(),provider_email_id=p_email_id where checkout_session_id=p_session;end if;
 return jsonb_build_object('status','sent','reference',p_session);
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_guard_live_confirmation_outbox()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='DELETE' then raise exception 'confirmation_history_immutable'; end if;
 if tg_op='UPDATE' then
  if (to_jsonb(new)-array['first_attempt_at','sent_at','provider_email_id']) is distinct from (to_jsonb(old)-array['first_attempt_at','sent_at','provider_email_id'])
    or (old.first_attempt_at is not null and old.first_attempt_at is distinct from new.first_attempt_at)
    or old.sent_at is not null then raise exception 'confirmation_history_immutable';end if;
 end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_read_live_streaming_login(p_user_id uuid, p_session text, p_reveal boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('accountId',l.user_id,'reference',l.checkout_session_id,'attemptId',l.attempt_id,
   'expiresAt',a.provider_expires_at,'usernameHash',a.username_hash,'email',lower(btrim(u.email)),
   'confirmedAt',u.email_confirmed_at,'state','credentials_ready')
   || case when p_reveal is true then jsonb_build_object('envelope',a.login_envelope) else '{}'::jsonb end
 from public.ks_live_streaming_logins l
 join public.ks_live_paid_fulfillments f using(attempt_id)
 join public.ks_live_provisioning_attempts a using(attempt_id)
 join public.ks_payment_receipts r on r.checkout_session_id=l.checkout_session_id
 join public.ks_setup_order_queue q on q.checkout_session_id=l.checkout_session_id
 join public.iptv_customers c on c.id=f.crm_customer_id
 join public.ks_crm_portal_links k on k.customer_id=c.id
 join auth.users u on u.id=l.user_id
 join public.profiles p on p.id=u.id
 where p_session ~ '^cs_live_[A-Za-z0-9]+$' and length(p_session)<=200 and p_reveal is not null
 and l.user_id=p_user_id and l.checkout_session_id=p_session
 and f.user_id=l.user_id and f.checkout_session_id=l.checkout_session_id
 and a.user_id=l.user_id and a.checkout_session_id=l.checkout_session_id and a.state='credentials_ready'
 and r.user_id=l.user_id and r.livemode=true and r.activated=false and r.expires_at is null
 and a.payment_intent_id=r.payment_intent_id
 and (q.payment_intent_id,q.user_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is not distinct from (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 and q.fulfillment_status='setup_complete' and a.connections=r.connections
 and c.external_id=a.provider_line_id::bigint and c.source='roomba_live_paid' and c.account_status='active'
 and c.trial=false and c.connections_allowed=a.connections and c.expiration_at=a.provider_expires_at
 and c.expiration_at>statement_timestamp()
 and encode(sha256(convert_to(c.username,'UTF8')),'hex')=a.username_hash
 and k.user_id=l.user_id and k.external_id=c.external_id
 and u.is_anonymous=false and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null
 and k.email_at_link=lower(btrim(u.email)) and k.confirmed_at_link=u.email_confirmed_at
 and lower(btrim(p.email))=lower(btrim(u.email));
$function$;

CREATE OR REPLACE FUNCTION public.ks_read_verified_live_payment_status(p_owner uuid, p_session text, p_intent text, p_amount integer, p_tier text, p_connections integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype; login jsonb; state text;
begin
 if p_owner is null or p_session is null or length(p_session)>200 or p_session !~ '^cs_live_[A-Za-z0-9]+$' or p_intent is null or p_amount is null or p_tier is null or p_connections is null then return null;end if;
 if not exists(select 1 from auth.users u where u.id=p_owner and u.email_confirmed_at is not null and u.is_anonymous=false) or not exists(select 1 from public.ks_live_checkout_requests x where x.user_id=p_owner and x.checkout_session_id=p_session and x.livemode and x.kind='new_service' and x.binding_version=1 and x.amount_cents=p_amount and x.tier=p_tier and x.connections=p_connections and x.currency='usd') then return null;end if;
 select * into r from public.ks_payment_receipts where checkout_session_id=p_session;
 if not found then return jsonb_build_object('reference',p_session,'accountId',p_owner,'state','receipt_pending');end if;
 if (r.user_id,r.payment_intent_id,r.livemode,r.amount_cents,r.tier,r.connections,r.currency,r.activated) is distinct from (p_owner,p_intent,true,p_amount,p_tier,p_connections,'usd'::text,false) or r.expires_at is not null then return null;end if;
 select * into q from public.ks_setup_order_queue where checkout_session_id=p_session;
 if not found or (q.user_id,q.payment_intent_id,q.livemode,q.amount_cents,q.tier,q.connections,q.duration_days,q.currency) is distinct from (r.user_id,r.payment_intent_id,r.livemode,r.amount_cents,r.tier,r.connections,r.duration_days,r.currency) then state:='requires_review';
 elsif q.fulfillment_status='awaiting_activation' then state:='awaiting_activation';
 elsif q.fulfillment_status='setup_complete' then
  login:=public.ks_read_live_streaming_login(p_owner,p_session,false);
  if login is not null and exists(select 1 from public.ks_live_billing_bindings b join public.iptv_payments v on v.id=b.payment_id join public.iptv_customers c on c.id=b.customer_id join public.ks_live_paid_fulfillments f on f.attempt_id=b.attempt_id and f.crm_customer_id=b.customer_id join public.profiles p on p.id=b.user_id where b.checkout_session_id=p_session and b.user_id=p_owner and b.payment_intent_id=p_intent and b.amount_cents=p_amount and b.currency='usd' and b.attempt_id::text=login->>'attemptId' and b.service_expires_at=(login->>'expiresAt')::timestamptz and v.customer_id=b.customer_id and v.reference=p_session and v.payment_status='paid' and v.payment_method='stripe_checkout' and v.amount*100=p_amount and c.payment_status='paid' and p.subscription_status='active' and p.stripe_checkout_session_id=p_session and p.stripe_payment_intent_id=p_intent and p.subscription_expires_at=b.service_expires_at) then state:='setup_complete';else state:='requires_review';end if;
 else state:='requires_review';end if;
 return jsonb_build_object('reference',p_session,'accountId',p_owner,'state',state);
end $function$;
create trigger ks_confirmation_history before update or delete on public.ks_live_confirmation_outbox for each row execute function public.ks_guard_live_confirmation_outbox();
