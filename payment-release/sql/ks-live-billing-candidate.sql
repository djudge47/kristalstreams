-- Candidate only; applies after storage, completion and credential candidates. No grants.
create table public.ks_live_billing_bindings(
 attempt_id uuid primary key references public.ks_live_paid_fulfillments(attempt_id) on delete restrict,
 checkout_session_id text not null unique references public.ks_payment_receipts(checkout_session_id) on delete restrict,
 payment_intent_id text not null unique,
 user_id uuid not null references auth.users(id) on delete restrict,
 customer_id uuid not null references public.iptv_customers(id) on delete restrict,
 payment_id uuid not null unique references public.iptv_payments(id) on delete restrict,
 amount_cents integer not null check(amount_cents>0),
 currency text not null check(currency='usd'),
 service_expires_at timestamptz not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table public.ks_live_billing_bindings enable row level security;
revoke all on public.ks_live_billing_bindings from public,anon,authenticated,service_role;
create trigger ks_live_billing_history before update or delete on public.ks_live_billing_bindings for each row execute function public.ks_guard_live_completion_history();
create or replace function public.ks_commit_live_paid_setup(p_attempt_id uuid,p_claim_token uuid,p_username text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.ks_live_provisioning_attempts%rowtype; r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype;
 f public.ks_live_paid_fulfillments%rowtype; d public.ks_live_reseller_dispatches%rowtype; c public.iptv_customers%rowtype; p public.profiles%rowtype;
 u record; route jsonb; customer uuid; ledger_id uuid; prices integer[]; expected_days integer;
begin
 -- Align with the existing receipt recorder: profile before receipt, then attempt and queue.
 select p0.* into p from public.profiles p0 join public.ks_live_provisioning_attempts a0 on a0.user_id=p0.id where a0.attempt_id=p_attempt_id for update of p0;
 if not found then raise exception 'verified_live_completion_required';end if;
 select r0.* into r from public.ks_payment_receipts r0 join public.ks_live_provisioning_attempts a0 on a0.checkout_session_id=r0.checkout_session_id where a0.attempt_id=p_attempt_id for update of r0;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt_id for update;
 if not found or a.claim_token is distinct from p_claim_token or r.livemode is distinct from true or r.user_id is distinct from a.user_id
 or r.payment_intent_id is distinct from a.payment_intent_id or r.activated is distinct from false or r.expires_at is not null
 or p_username is null or p_username !~ '^[A-Za-z0-9_.-]{8,64}$' or encode(sha256(convert_to(p_username,'UTF8')),'hex') is distinct from a.username_hash then raise exception 'verified_live_completion_required';end if;
 select * into q from public.ks_setup_order_queue where checkout_session_id=a.checkout_session_id for update;
 if not found or (q.payment_intent_id,q.user_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency) is distinct from (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency) then raise exception 'live_queue_mismatch';end if;
 select * into f from public.ks_live_paid_fulfillments where attempt_id=a.attempt_id;
 if found then
  select * into c from public.iptv_customers where id=f.crm_customer_id;
  if not found or a.state<>'credentials_ready' or q.fulfillment_status<>'setup_complete' or f.user_id<>a.user_id or f.checkout_session_id<>a.checkout_session_id
  or c.source<>'roomba_live_paid' or c.external_id<>a.provider_line_id::bigint or c.username<>p_username
  or not exists(select 1 from public.ks_live_streaming_logins l where l.attempt_id=a.attempt_id and l.user_id=a.user_id and l.checkout_session_id=a.checkout_session_id)
  then raise exception 'live_completion_binding_changed';end if;
  if not exists(select 1 from public.ks_live_billing_bindings b join public.iptv_payments v on v.id=b.payment_id
    where b.attempt_id=a.attempt_id and b.checkout_session_id=a.checkout_session_id and b.payment_intent_id=a.payment_intent_id and b.user_id=a.user_id and b.customer_id=f.crm_customer_id
    and b.amount_cents=r.amount_cents and v.customer_id=b.customer_id and v.reference=b.checkout_session_id and v.amount*100=b.amount_cents and v.payment_method='stripe_checkout' and v.payment_status='paid')
    then raise exception 'live_billing_binding_changed';end if;
  return jsonb_build_object('ok',true,'state','credentials_ready','replayed',true);
 end if;
 if a.state<>'provider_verified' or a.provider_expires_at<=clock_timestamp() or q.fulfillment_status<>'awaiting_activation' then raise exception 'verified_live_completion_required';end if;
 select * into d from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id and reseller_id=a.reseller_id for update;
 if not found or d.credit_cost_units<>a.credit_cost_units then raise exception 'live_dispatch_claim_required';end if;
 select * into p from public.profiles where id=a.user_id for update;
 if not found or p.subscription_status is distinct from 'inactive' or p.active_connections is distinct from 0
 or p.subscription_expires_at is not null or p.stripe_checkout_session_id is not null or p.stripe_payment_intent_id is not null then raise exception 'customer_profile_mismatch';end if;
 case r.tier when 'bronze' then prices:=array[2000,3500,5000,6500,8000];expected_days:=30;
 when 'silver' then prices:=array[4500,7500,11000,14000,17500];expected_days:=90;
 when 'gold' then prices:=array[6000,10500,15000,19500,24000];expected_days:=180;
 when 'platinum' then prices:=array[9500,16500,23500,30500,37500];expected_days:=365;
 else raise exception 'invalid_live_receipt_price'; end case;
 if r.connections not between 1 and 5 or r.connections is distinct from a.connections or r.amount_cents is distinct from prices[r.connections] or r.duration_days is distinct from expected_days or r.currency is distinct from 'usd' or r.recorded_at is null or r.recorded_at>clock_timestamp() then raise exception 'invalid_live_receipt_price'; end if;
 select id,email,email_confirmed_at,is_anonymous into u from auth.users where id=a.user_id for share;
 if not found or u.is_anonymous is distinct from false or u.email_confirmed_at is null or lower(btrim(u.email)) is distinct from lower(btrim(p.email)) then raise exception 'confirmed_customer_required';end if;
 route:=public.ks_paid_order_route_candidate(a.checkout_session_id);
 if route->>'destination' is distinct from 'new_service_review' or route->>'reason' is distinct from 'new_service_requested' or route->>'user_id' is distinct from a.user_id::text then raise exception 'live_order_requires_review';end if;
 lock table public.iptv_customers in share row exclusive mode;
 lock table public.iptv_payments in share row exclusive mode;
 if exists(select 1 from public.iptv_payments v where v.reference in (r.checkout_session_id,r.payment_intent_id)) then raise exception 'stripe_receipt_already_represented'; end if;
 if public.ks_assert_preview_new_customer(a.user_id) is distinct from true or exists(select 1 from public.ks_crm_portal_links where user_id=a.user_id)
 or exists(select 1 from public.iptv_customers where external_id=a.provider_line_id::bigint or username=p_username or lower(email)=lower(p.email)) then raise exception 'crm_identity_conflict';end if;
 insert into public.iptv_customers(external_id,username,customer_name,email,package_name,trial,connections_allowed,expiration_at,renewal_at,monthly_price,payment_status,last_payment_at,account_status,source)
 values(a.provider_line_id::bigint,p_username,p.full_name,lower(btrim(p.email)),a.package_months||case when a.package_months=1 then ' Month + ' else ' Months + ' end||a.connections||case when a.connections=1 then ' Connection' else ' Connections' end,false,a.connections,a.provider_expires_at,a.provider_expires_at,round(r.amount_cents::numeric/a.package_months)/100,'paid',r.recorded_at,'active','roomba_live_paid') returning id into customer;
 insert into public.ks_crm_portal_links(customer_id,user_id,email_at_link,confirmed_at_link,external_id,linked_by) values(customer,a.user_id,lower(btrim(u.email)),u.email_confirmed_at,a.provider_line_id::bigint,d.approver_id);
 insert into public.ks_live_paid_fulfillments(attempt_id,checkout_session_id,user_id,crm_customer_id,approver_id,approval_hash,credit_cost_units,balance_before_units,claimed_at) values(a.attempt_id,a.checkout_session_id,a.user_id,customer,d.approver_id,d.approval_hash,d.credit_cost_units,d.balance_units,d.claimed_at);
 insert into public.ks_live_streaming_logins(attempt_id,checkout_session_id,user_id) values(a.attempt_id,a.checkout_session_id,a.user_id);
 insert into public.iptv_customer_activity(customer_id,activity_type,title,details) values(customer,'roomba_live_paid_setup','Verified paid setup','Verified provider result; login remains encrypted.');
 update public.ks_live_provisioning_attempts set state='credentials_ready' where attempt_id=a.attempt_id;
 update public.ks_setup_order_queue set fulfillment_status='setup_complete' where checkout_session_id=a.checkout_session_id;
 insert into public.iptv_payments(customer_id,amount,payment_method,payment_status,paid_at,period_start,period_end,reference,notes)
 values(customer,r.amount_cents::numeric/100,'stripe_checkout','paid',r.recorded_at,clock_timestamp(),a.provider_expires_at,r.checkout_session_id,'Verified website purchase; paid_at is receipt recording time.') returning id into ledger_id;
 insert into public.ks_live_billing_bindings(attempt_id,checkout_session_id,payment_intent_id,user_id,customer_id,payment_id,amount_cents,currency,service_expires_at)
 values(a.attempt_id,a.checkout_session_id,a.payment_intent_id,a.user_id,customer,ledger_id,r.amount_cents,r.currency,a.provider_expires_at);
 update public.profiles set subscription_tier=r.tier,subscription_status='active',subscription_expires_at=a.provider_expires_at,connections_allowed=r.connections,stripe_checkout_session_id=r.checkout_session_id,stripe_payment_intent_id=r.payment_intent_id
 where id=a.user_id;
 delete from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id;
 -- The receipt remains immutable receipt-only; no legacy activation RPC, recurring charge or extra Stripe payment.
 return jsonb_build_object('ok',true,'state','credentials_ready','replayed',false);
end; $$;

revoke all on function public.ks_commit_live_paid_setup(uuid,uuid,text) from public,anon,authenticated,service_role;
