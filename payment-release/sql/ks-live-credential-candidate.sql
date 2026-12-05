-- Candidate only. No grants and no public credential endpoint.
-- Availability explicitly omits the envelope. Current confirmed ownership and
-- completed receipt, queue, fulfillment, provider identity and CRM link must agree.
create function public.ks_read_live_streaming_login(p_user_id uuid,p_session text,p_reveal boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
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
$$;
revoke all on function public.ks_read_live_streaming_login(uuid,text,boolean) from public,anon,authenticated,service_role;
