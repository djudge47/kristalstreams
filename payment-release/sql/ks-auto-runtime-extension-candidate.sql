-- Reviewed runtime extension candidate: install only with existing controls locked.
-- No grant, activation, policy insertion, or provider call.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled) or not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled) or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled) then raise exception 'automatic_extension_requires_locked_controls';end if;
end $$;
create function ks_auto_execution_gateway.read_policy(p_claim uuid,p_reseller text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; p ks_auto_execution_gateway.dispatch_policy%rowtype; used numeric; orders bigint; t timestamptz; day_start timestamptz;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 t:=clock_timestamp();
 if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>t) then return null;end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found then return null;end if;
 select * into p from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_reseller and enabled and valid_until>t;
 if not found or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=p.sponsor_id) or not exists(select 1 from auth.users where id=p.sponsor_id and email_confirmed_at is not null and is_anonymous is false and (banned_until is null or banned_until<=t)) then return null;end if;
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 select coalesce(sum(l.cost_units),0),count(*) into used,orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id)
 where l.reseller_id=p.reseller_id and (l.authorized_at>=day_start or a.state<>'credentials_ready' or a.updated_at>=day_start);
 return jsonb_build_object('policy',jsonb_build_object('enabled',true,'maxOrderUnits',p.max_order_units::text,'maxDailyUnits',p.max_daily_units::text,'minimumReserveUnits',p.min_reserve_units::text,'maxDailyOrders',p.max_daily_orders),
 'budget',jsonb_build_object('includesUncertain',true,'reservedAndSpentUnits',used::text,'reservedAndSpentOrders',orders),'sponsorId',p.sponsor_id,'revision',p.revision,'validUntil',floor(extract(epoch from p.valid_until)*1000),'packageId',p.package_id,'packageFingerprint',p.package_fingerprint);
end $$;
create function ks_auto_execution_gateway.notify_claim(p_claim uuid,p_operation text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>4096 then raise exception 'automatic_notification_denied';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found or p_args->>'p_session' is distinct from c.checkout_session_id or not exists(select 1 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id) where l.claim_id=c.claim_id and a.checkout_session_id=c.checkout_session_id and a.user_id=c.owner_id and a.payment_intent_id=c.payment_intent_id and a.state='credentials_ready') then raise exception 'automatic_notification_denied';end if;
 if p_operation='prepare' then
  if (p_args->>'p_owner')::uuid is distinct from c.owner_id or p_args->>'p_intent' is distinct from c.payment_intent_id or (p_args->>'p_amount')::int is distinct from 2000 or p_args->>'p_tier' is distinct from 'bronze' or (p_args->>'p_connections')::int is distinct from 1 then raise exception 'automatic_notification_denied';end if;
  if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp()) then return jsonb_build_object('status','not_ready');end if;
  return public.ks_prepare_verified_live_confirmation(c.checkout_session_id,c.owner_id,c.payment_intent_id,2000,'bronze',1);
 elsif p_operation='finish' then
  return public.ks_finish_live_confirmation(c.checkout_session_id,p_args->>'p_email_id');
 end if;
 raise exception 'automatic_notification_denied';
end $$;
revoke all on function ks_auto_execution_gateway.read_policy(uuid,text),ks_auto_execution_gateway.notify_claim(uuid,text,jsonb) from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_live_order_worker,ks_saved_order_worker;
commit;
