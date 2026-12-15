CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.read_policy(p_claim uuid, p_reseller text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$
