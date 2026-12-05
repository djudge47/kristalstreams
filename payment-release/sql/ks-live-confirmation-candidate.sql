-- Candidate only; apply after verified billing candidate. No production grants.
create table public.ks_live_confirmation_outbox(
 checkout_session_id text primary key references public.ks_live_billing_bindings(checkout_session_id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 recipient text not null check(length(recipient)<=254),
 payload jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 first_attempt_at timestamptz,
 sent_at timestamptz,
 provider_email_id text unique,
 check((sent_at is null and provider_email_id is null) or (sent_at is not null and provider_email_id is not null and first_attempt_at is not null))
);
alter table public.ks_live_confirmation_outbox enable row level security;
revoke all on public.ks_live_confirmation_outbox from public,anon,authenticated,service_role;
create function public.ks_guard_live_confirmation_outbox() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'confirmation_history_immutable'; end if;
 if tg_op='UPDATE' then
  if (to_jsonb(new)-array['first_attempt_at','sent_at','provider_email_id']) is distinct from (to_jsonb(old)-array['first_attempt_at','sent_at','provider_email_id'])
    or (old.first_attempt_at is not null and old.first_attempt_at is distinct from new.first_attempt_at)
    or old.sent_at is not null then raise exception 'confirmation_history_immutable';end if;
 end if;
 return new;
end; $$;
create trigger ks_confirmation_history before update or delete on public.ks_live_confirmation_outbox for each row execute function public.ks_guard_live_confirmation_outbox();
create function public.ks_enqueue_live_confirmation(p_user_id uuid,p_session text) returns void language plpgsql security invoker set search_path='' as $$
declare profile_row public.profiles%rowtype; b public.ks_live_billing_bindings%rowtype; r public.ks_payment_receipts%rowtype; u record; a public.ks_live_provisioning_attempts%rowtype; link record; msg text;
begin
 select * into profile_row from public.profiles where id=p_user_id;
 if not found then raise exception 'verified_confirmation_binding_required';end if;
 select * into b from public.ks_live_billing_bindings where user_id=p_user_id and checkout_session_id=p_session;
 if not found then raise exception 'verified_confirmation_binding_required';end if;
 if exists(select 1 from public.ks_live_confirmation_outbox where checkout_session_id=b.checkout_session_id) then return;end if;
 select * into r from public.ks_payment_receipts where checkout_session_id=b.checkout_session_id;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=b.attempt_id;
 select email,email_confirmed_at,is_anonymous into u from auth.users where id=b.user_id;
 select k.email_at_link,k.confirmed_at_link,k.user_id into link from public.ks_crm_portal_links k where k.customer_id=b.customer_id;
 if not found or profile_row.subscription_status is distinct from 'active' or profile_row.subscription_tier is distinct from r.tier
 or profile_row.subscription_expires_at is distinct from b.service_expires_at or profile_row.connections_allowed is distinct from r.connections
 or profile_row.stripe_checkout_session_id is distinct from b.checkout_session_id or profile_row.stripe_payment_intent_id is distinct from b.payment_intent_id or r.livemode is distinct from true or r.user_id is distinct from profile_row.id
 or a.state is distinct from 'credentials_ready' or b.service_expires_at<=clock_timestamp()
 or u.is_anonymous is distinct from false or u.email_confirmed_at is null or link.user_id is distinct from profile_row.id
 or link.email_at_link is distinct from lower(btrim(u.email)) or link.confirmed_at_link is distinct from u.email_confirmed_at
 or lower(btrim(profile_row.email)) is distinct from lower(btrim(u.email))
 or coalesce(u.email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or not exists(select 1 from public.ks_setup_order_queue q where q.checkout_session_id=b.checkout_session_id and q.user_id=b.user_id and q.fulfillment_status='setup_complete')
 then raise exception 'verified_confirmation_binding_required';end if;
 msg:=concat_ws(E'\n','Your Kristal Streams streaming service is ready.','','Package: '||initcap(r.tier),
 'Connections: '||r.connections,'Payment recorded: USD '||to_char(b.amount_cents::numeric/100,'FM999999990.00'),
 'Service expiration (UTC): '||to_char(b.service_expires_at at time zone 'UTC','YYYY-MM-DD HH24:MI'),
 '', 'Sign in to your secure dashboard to retrieve your streaming login: https://www.kristalstream.com/dashboard',
 'Your website password and streaming player login are separate. Do not share your credentials.',
 'Need help? Visit https://www.kristalstream.com/support. Do not pay again for this order.');
 insert into public.ks_live_confirmation_outbox(checkout_session_id,user_id,recipient,payload)
 values(b.checkout_session_id,b.user_id,lower(btrim(u.email)),jsonb_build_object('from','Kristal Streams <noreply@kristalstream.com>','to',jsonb_build_array(lower(btrim(u.email))),'subject','Your Kristal Streams service is ready','text',msg));
 return;
end; $$;
create function public.ks_prepare_live_confirmation(p_session text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.ks_live_confirmation_outbox%rowtype; u record; p public.profiles%rowtype;
begin
 select * into o from public.ks_live_confirmation_outbox where checkout_session_id=p_session for update;
 if not found then return jsonb_build_object('status','not_ready');end if;
 if o.sent_at is not null then return jsonb_build_object('status','sent');end if;
 select email,email_confirmed_at,is_anonymous into u from auth.users where id=o.user_id;
 select * into p from public.profiles where id=o.user_id;
 if not found or u.is_anonymous is distinct from false or u.email_confirmed_at is null or lower(btrim(u.email)) is distinct from o.recipient
 or lower(btrim(p.email)) is distinct from o.recipient or p.subscription_status is distinct from 'active'
 or p.subscription_expires_at<=clock_timestamp() or p.stripe_checkout_session_id is distinct from o.checkout_session_id
 or not exists(select 1 from public.ks_live_billing_bindings b join public.ks_crm_portal_links k on k.customer_id=b.customer_id join public.iptv_customers c on c.id=b.customer_id
 where b.checkout_session_id=o.checkout_session_id and b.user_id=o.user_id and k.user_id=o.user_id and k.email_at_link=o.recipient and k.confirmed_at_link=u.email_confirmed_at and c.account_status='active' and c.expiration_at=b.service_expires_at and c.expiration_at>clock_timestamp())
 then return jsonb_build_object('status','requires_review');end if;
 if o.first_attempt_at is null then update public.ks_live_confirmation_outbox set first_attempt_at=clock_timestamp() where checkout_session_id=p_session returning * into o;end if;
 if o.first_attempt_at<=clock_timestamp()-interval '23 hours' then return jsonb_build_object('status','requires_review');end if;
 return jsonb_build_object('status','prepared','reference',o.checkout_session_id,'recipient',o.recipient,'firstAttemptAt',o.first_attempt_at,'payload',o.payload);
end; $$;
create function public.ks_finish_live_confirmation(p_session text,p_email_id text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.ks_live_confirmation_outbox%rowtype;
begin
 if p_email_id is null or p_email_id !~ '^[A-Za-z0-9_-]{1,200}$' then raise exception 'invalid_email_receipt';end if;
 select * into o from public.ks_live_confirmation_outbox where checkout_session_id=p_session for update;
 if not found or o.first_attempt_at is null then raise exception 'confirmation_not_prepared';end if;
 if o.sent_at is not null then if o.provider_email_id is distinct from p_email_id then raise exception 'confirmation_receipt_conflict';end if;
 else update public.ks_live_confirmation_outbox set sent_at=clock_timestamp(),provider_email_id=p_email_id where checkout_session_id=p_session;end if;
 return jsonb_build_object('status','sent','reference',p_session);
end; $$;
revoke all on function public.ks_guard_live_confirmation_outbox(),public.ks_enqueue_live_confirmation(uuid,text),public.ks_prepare_live_confirmation(text),public.ks_finish_live_confirmation(text,text) from public,anon,authenticated,service_role;

-- Only this new-service transaction invokes the private queue function.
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
 perform public.ks_enqueue_live_confirmation(a.user_id,a.checkout_session_id);
 delete from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id;
 -- The receipt remains immutable receipt-only; no legacy activation RPC, recurring charge or extra Stripe payment.
 return jsonb_build_object('ok',true,'state','credentials_ready','replayed',false);
end; $$;

revoke all on function public.ks_commit_live_paid_setup(uuid,uuid,text) from public,anon,authenticated,service_role;
