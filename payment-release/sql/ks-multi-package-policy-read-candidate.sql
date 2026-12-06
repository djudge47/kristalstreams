-- Locked candidate: read-only multi-package policy lookup.
-- Existing Bronze worker functions are unchanged. No grants or activation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled)
 or not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled)
 then raise exception 'locked_controls_required';end if;
end $$;
create function ks_auto_execution_gateway.read_package_policy(p_claim uuid,p_reseller text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype;
 p ks_auto_execution_gateway.dispatch_policy%rowtype;
 pkg ks_auto_execution_gateway.verified_package_catalog%rowtype;
 t timestamptz; day_start timestamptz; used numeric; orders bigint;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 t:=clock_timestamp();
 if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>t)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled)
 then return null;end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found then return null;end if;
 select * into p from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_reseller and enabled and valid_until>t;
 if not found or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled and operator_id=p.sponsor_id)
 or not exists(select 1 from auth.users where id=p.sponsor_id and email_confirmed_at is not null and is_anonymous is false and (banned_until is null or banned_until<=t))
 then return null;end if;
 -- Select the package from the immutable paid order, never from a caller's choice.
 select k.* into pkg
 from public.ks_payment_receipts r
 join public.ks_setup_order_queue q on q.checkout_session_id=r.checkout_session_id
 join public.ks_setup_purchase_intents i on i.checkout_session_id=r.checkout_session_id
 join ks_auto_execution_gateway.verified_package_catalog k on k.tier=r.tier and k.connections=r.connections and k.price_cents=r.amount_cents
 join ks_auto_execution_gateway.package_approval a on a.package_id=k.package_id and a.fingerprint=k.fingerprint and a.cost_units=k.cost_units
 where r.checkout_session_id=c.checkout_session_id and r.payment_intent_id=c.payment_intent_id and r.user_id=c.owner_id
 and r.livemode is true and r.activated is false and r.expires_at is null and r.currency='usd'
 and r.duration_days=case k.months when 1 then 30 when 3 then 90 when 6 then 180 when 12 then 365 end
 and q.fulfillment_status='awaiting_activation'
 and (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is not distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 and i.user_id=c.owner_id and i.kind='new_service' and i.new_service_attested is true and i.source='authenticated_checkout' and i.captured_at<=r.recorded_at
 and a.reseller_id=p.reseller_id and a.policy_revision=p.revision and a.enabled
 and k.cost_units<=p.max_order_units;
 if not found then return null;end if;
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 select coalesce(sum(l.cost_units),0),count(*) into used,orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts v using(attempt_id)
 where l.reseller_id=p.reseller_id and (l.authorized_at>=day_start or v.state<>'credentials_ready' or v.updated_at>=day_start);
 if used+pkg.cost_units>p.max_daily_units or orders>=p.max_daily_orders then return null;end if;
 return jsonb_build_object('policy',jsonb_build_object('enabled',true,'maxOrderUnits',p.max_order_units::text,'maxDailyUnits',p.max_daily_units::text,'minimumReserveUnits',p.min_reserve_units::text,'maxDailyOrders',p.max_daily_orders),
 'budget',jsonb_build_object('includesUncertain',true,'reservedAndSpentUnits',used::text,'reservedAndSpentOrders',orders),
 'sponsorId',p.sponsor_id,'revision',p.revision,'validUntil',floor(extract(epoch from p.valid_until)*1000),
 'packageId',pkg.package_id,'packageFingerprint',pkg.fingerprint,'packageCostUnits',pkg.cost_units::text,
 'tier',pkg.tier,'connections',pkg.connections,'months',pkg.months,'priceCents',pkg.price_cents);
end $$;
revoke all on function ks_auto_execution_gateway.read_package_policy(uuid,text) from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_live_order_worker,ks_saved_order_worker;
commit;
