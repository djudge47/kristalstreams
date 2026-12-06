-- Candidate only. No new operational grants. Validate the completed paid order
-- against the fresh Stripe settlement evidence before accessing the frozen message.
create function public.ks_prepare_verified_live_confirmation(p_session text,p_owner uuid,p_intent text,p_amount integer,p_tier text,p_connections integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v jsonb;
begin
 if p_session is null or p_session !~ '^cs_live_[A-Za-z0-9]+$' or p_owner is null or p_intent is null or p_amount is null or p_tier is null or p_connections is null then return jsonb_build_object('status','requires_review');end if;
 if not exists(select 1 from public.ks_live_confirmation_outbox o where o.checkout_session_id=p_session) then return jsonb_build_object('status','not_ready');end if;
 if not exists(
 select 1 from public.ks_live_confirmation_outbox o
 join public.ks_live_billing_bindings b on b.checkout_session_id=o.checkout_session_id and b.user_id=o.user_id
 join public.ks_payment_receipts r on r.checkout_session_id=b.checkout_session_id and r.payment_intent_id=b.payment_intent_id and r.user_id=b.user_id
 join public.ks_live_paid_fulfillments f on f.attempt_id=b.attempt_id and f.checkout_session_id=b.checkout_session_id and f.user_id=b.user_id and f.crm_customer_id=b.customer_id
 join public.ks_live_provisioning_attempts a on a.attempt_id=b.attempt_id and a.checkout_session_id=b.checkout_session_id and a.user_id=b.user_id and a.payment_intent_id=b.payment_intent_id
 join public.ks_live_streaming_logins l on l.attempt_id=a.attempt_id and l.user_id=a.user_id and l.checkout_session_id=a.checkout_session_id
 join public.ks_setup_order_queue q on q.checkout_session_id=r.checkout_session_id and q.user_id=r.user_id and q.payment_intent_id=r.payment_intent_id
 join public.iptv_payments v on v.id=b.payment_id and v.customer_id=b.customer_id
 join public.iptv_customers c on c.id=b.customer_id
 join public.profiles p on p.id=b.user_id
 join auth.users u on u.id=b.user_id
 join public.ks_crm_portal_links k on k.customer_id=b.customer_id and k.user_id=b.user_id
 where b.checkout_session_id=p_session and b.user_id=p_owner and b.payment_intent_id=p_intent and b.amount_cents=p_amount
 and r.amount_cents=p_amount and r.tier=p_tier and r.connections=p_connections and r.currency='usd' and b.currency='usd'
 and r.livemode and not r.activated and r.expires_at is null and q.livemode and q.fulfillment_status='setup_complete'
 and (q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)=(r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 and a.state='credentials_ready' and a.provider_line_id::bigint=c.external_id and a.connections=p_connections
 and b.service_expires_at=a.provider_expires_at and b.service_expires_at>clock_timestamp()
 and v.reference=p_session and v.amount*100=p_amount and v.payment_method='stripe_checkout' and v.payment_status='paid'
 and c.payment_status='paid' and c.account_status='active' and c.source='roomba_live_paid' and not c.trial and c.expiration_at=b.service_expires_at and c.connections_allowed=p_connections
 and p.subscription_status='active' and p.subscription_tier=p_tier and p.subscription_expires_at=b.service_expires_at and p.connections_allowed=p_connections
 and p.stripe_checkout_session_id=p_session and p.stripe_payment_intent_id=p_intent
 and u.email_confirmed_at is not null and not u.is_anonymous and k.confirmed_at_link=u.email_confirmed_at
 and lower(btrim(u.email))=o.recipient and lower(btrim(p.email))=o.recipient and k.email_at_link=o.recipient and lower(btrim(c.email))=o.recipient
 ) then return jsonb_build_object('status','requires_review');end if;
 v:=public.ks_prepare_live_confirmation(p_session);
 if v->>'status'='prepared' then return v||jsonb_build_object('ownerId',p_owner,'paymentIntentId',p_intent,'amountCents',p_amount);end if;
 return v;
end $$;
revoke all on function public.ks_prepare_verified_live_confirmation(text,uuid,text,integer,text,integer) from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator;
