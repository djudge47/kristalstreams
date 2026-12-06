-- Locked candidate, not an activation migration. Preserve existing pilot mode.
-- General admission is explicitly separate and defaults false.
-- Serialize one unresolved checkout globally; never release merely on elapsed time.
-- A completed fulfillment releases its slot. Abandoned/uncertain payment requires
-- verified Stripe reconciliation before releasing capacity (not implemented here).
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled)
 or not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled)
 then raise exception 'general_admission_requires_locked_controls';end if;
end $$;
alter table public.ks_live_checkout_control add column general_bronze_enabled boolean not null default false;
alter table public.ks_live_checkout_control add constraint ks_general_bronze_exclusive check(not general_bronze_enabled or (pilot_owner is null and pilot_until is null));
create or replace function public.ks_assert_live_new_checkout_owner(p_owner uuid,p_request uuid,p_email text) returns void
language plpgsql security invoker set search_path='' as $$
declare p public.profiles%rowtype; c public.ks_live_checkout_control%rowtype; policy ks_auto_execution_gateway.dispatch_policy%rowtype; t timestamptz; used numeric; orders bigint;
begin
 -- Exclusive row lock serializes admission, including first reservation insertion.
 select * into c from public.ks_live_checkout_control where singleton and enabled for update;
 if not found then raise exception 'live_checkout_locked';end if;
 t:=clock_timestamp();
 if not c.general_bronze_enabled then
  if c.pilot_owner is null or c.pilot_until<=t or c.pilot_owner is distinct from p_owner then raise exception 'pilot_customer_required';end if;
 else
  -- Existing checkout sessions last one hour. Require additional fulfillment margin.
  perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>t+interval '90 minutes' for share;
  if not found then raise exception 'automatic_fulfillment_unavailable';end if;
  if not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled) then raise exception 'manual_worker_must_be_locked';end if;
  select * into strict policy from ks_auto_execution_gateway.dispatch_policy where enabled and valid_until>t+interval '90 minutes' for share;
  if policy.max_order_units<>1000000 or policy.max_daily_units<>3000000 or policy.min_reserve_units<>2000000 or policy.max_daily_orders<>3
   or not exists(select 1 from ks_live_execution_gateway.execution_control e join auth.users u on u.id=e.operator_id where e.singleton and e.operator_id=policy.sponsor_id and u.email_confirmed_at is not null and u.is_anonymous=false and (u.banned_until is null or u.banned_until<=t))
   or not exists(select 1 from pg_catalog.pg_roles where rolname='ks_auto_order_worker' and rolcanlogin and rolvaliduntil>t+interval '90 minutes')
   or not has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','USAGE')
  then raise exception 'automatic_fulfillment_unavailable';end if;
  select coalesce(sum(l.cost_units),0),count(*) into used,orders
  from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id)
  where l.reseller_id=policy.reseller_id and (l.authorized_at>=date_trunc('day',t at time zone 'UTC') at time zone 'UTC' or a.state<>'credentials_ready' or a.updated_at>=date_trunc('day',t at time zone 'UTC') at time zone 'UTC');
  if used+1000000>policy.max_daily_units or orders>=policy.max_daily_orders then raise exception 'daily_capacity_unavailable';end if;
  -- Never assume a missing receipt or an expired local timestamp proves nonpayment.
  -- A single unresolved session (including an unbound request) holds the global slot.
  if exists(select 1 from public.ks_live_checkout_requests r
   where r.livemode is true and (r.user_id,r.request_id) is distinct from (p_owner,p_request)
   and not exists(select 1 from public.ks_setup_order_queue q join public.ks_live_provisioning_attempts a on a.checkout_session_id=q.checkout_session_id and a.user_id=q.user_id and a.payment_intent_id=q.payment_intent_id
    where q.checkout_session_id=r.checkout_session_id and q.user_id=r.user_id and q.fulfillment_status='setup_complete' and a.state='credentials_ready'))
   or exists(select 1 from public.ks_setup_order_queue q where q.livemode is true and q.fulfillment_status in ('awaiting_activation','requires_review'))
  then raise exception 'checkout_capacity_reserved';end if;
 end if;
 if p_owner is null or p_request is null or p_email is null then raise exception 'checkout_owner_required';end if;
 select * into p from public.profiles where id=p_owner for update;
 if not found or p.subscription_status is distinct from 'inactive' or p.active_connections is distinct from 0
 or p.subscription_expires_at is not null or p.stripe_checkout_session_id is not null or p.stripe_payment_intent_id is not null
 or lower(btrim(p.email)) is distinct from lower(btrim(p_email))
 or not exists(select 1 from auth.users u where u.id=p_owner and u.email_confirmed_at is not null and u.is_anonymous=false and lower(btrim(u.email))=lower(btrim(p_email)) and (u.banned_until is null or u.banned_until<=clock_timestamp()))
 or public.ks_assert_preview_new_customer(p_owner) is distinct from true
 or exists(select 1 from public.ks_crm_portal_links where user_id=p_owner)
 or exists(select 1 from public.ks_payment_receipts where user_id=p_owner and livemode)
 or exists(select 1 from public.ks_live_checkout_requests where user_id=p_owner and request_id<>p_request)
 then raise exception 'new_service_checkout_requires_review';end if;
end $$;
revoke all on function public.ks_assert_live_new_checkout_owner(uuid,uuid,text) from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator,ks_auto_order_worker;
commit;
