-- Read-only status candidate; no production grants. No credential envelope returned.
create function public.ks_read_verified_live_payment_status(p_owner uuid,p_session text,p_intent text,p_amount integer,p_tier text,p_connections integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
end $$;
revoke all on function public.ks_read_verified_live_payment_status(uuid,text,text,integer,text,integer) from public,anon,authenticated,service_role,ks_live_order_worker,ks_saved_order_worker,authenticator;
