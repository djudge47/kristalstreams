-- Companion to ks-public-catalog-admission-candidate.sql. Staged only.
-- Keep the designated Bronze pilot unchanged. Do not apply or grant to worker
-- until the native gateway and complete checkout/receipt/dispatch tests pass.
begin;
do $$begin
 if exists(select 1 from ks_auto_execution_gateway.control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_policy where enabled or public_checkout_enabled)
 or exists(select 1 from public.ks_live_checkout_control where enabled)
 then raise exception 'public_catalog_install_requires_locked_clear_baseline';end if;
end$$;
create function ks_auto_execution_gateway.has_public_checkout_hold(p_session text)
returns boolean language sql set search_path='' as $$
 select exists(select 1 from ks_auto_execution_gateway.public_checkout_holds h
  join public.ks_live_checkout_requests r using(user_id,request_id)
  where r.checkout_session_id=p_session);
$$;
revoke all on function ks_auto_execution_gateway.has_public_checkout_hold(text) from public,anon,authenticated,service_role,ks_auto_order_worker;
create function ks_auto_execution_gateway.public_catalog_order(p_session text)
returns table(owner_id uuid,request_id uuid,reseller_id text,policy_revision uuid,package_id text,
 package_fingerprint text,cost_units bigint,months integer,connections integer,tier text,price_cents integer,duration_days integer)
language sql set search_path='' as $$
 select h.user_id,h.request_id,h.reseller_id,h.policy_revision,h.package_id,h.package_fingerprint,
 h.cost_units,v.months,v.connections,v.tier,v.price_cents,r.duration_days
 from ks_auto_execution_gateway.public_checkout_holds h
 join public.ks_live_checkout_requests r using(user_id,request_id)
 cross join lateral ks_auto_execution_gateway.public_catalog_package(h.reseller_id,h.policy_revision,r.tier,r.connections) v
 where r.checkout_session_id=p_session and r.livemode and r.binding_version=1 and r.kind='new_service'
 and not exists(select 1 from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id)=(h.user_id,h.request_id))
 and (h.package_id,h.package_fingerprint,h.cost_units)=(v.package_id,v.fingerprint,v.cost_units)
 and r.amount_cents=v.price_cents and r.currency='usd'
 and r.duration_days=case v.months when 1 then 30 when 3 then 90 when 6 then 180 when 12 then 365 end;
$$;
revoke all on function ks_auto_execution_gateway.public_catalog_order(text) from public,anon,authenticated,service_role,ks_auto_order_worker;

CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.claim_next()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q public.ks_setup_order_queue%rowtype; c ks_auto_execution_gateway.claims%rowtype;
begin
 if session_user <> 'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required'; end if;
 if current_setting('transaction_isolation') <> 'read committed' then raise exception 'automatic_worker_isolation_required'; end if;
 perform 1 from ks_auto_execution_gateway.control
 where singleton and enabled and enabled_until>clock_timestamp() for share;
 if not found then return jsonb_build_object('state','locked');end if;
 select x.* into q from public.ks_setup_order_queue x
 join public.ks_payment_receipts r on r.checkout_session_id=x.checkout_session_id
 join public.ks_setup_purchase_intents i on i.checkout_session_id=x.checkout_session_id
 where x.livemode is true and x.fulfillment_status='awaiting_activation'
 and x.currency='usd' and (
   (x.tier='bronze' and x.connections=1 and x.duration_days=30 and x.amount_cents=2000
     and not ks_auto_execution_gateway.has_public_checkout_hold(x.checkout_session_id)
     and exists(select 1 from ks_auto_execution_gateway.dispatch_policy p where p.scope='designated_bronze_v1' and p.enabled and p.valid_until>clock_timestamp()))
   or exists(select 1 from ks_auto_execution_gateway.public_catalog_order(x.checkout_session_id) p
     where (p.owner_id,p.tier,p.connections,p.duration_days,p.price_cents)=(x.user_id,x.tier,x.connections,x.duration_days,x.amount_cents))
 )
 and x.checkout_session_id ~ '^cs_live_[A-Za-z0-9]+$' and x.payment_intent_id ~ '^pi_[A-Za-z0-9]+$'
 and r.livemode is true and r.activated is false and r.expires_at is null
 and r.payment_intent_id=x.payment_intent_id and r.user_id=x.user_id and r.tier=x.tier
 and r.connections=x.connections and r.duration_days=x.duration_days
 and r.amount_cents=x.amount_cents and r.currency=x.currency
 and i.user_id=x.user_id and i.kind='new_service' and i.new_service_attested is true
 and i.source='authenticated_checkout' and i.captured_at<=r.recorded_at
 and not exists(select 1 from public.ks_live_provisioning_attempts a where a.checkout_session_id=x.checkout_session_id or a.payment_intent_id=x.payment_intent_id)
 and not exists(select 1 from ks_auto_execution_gateway.claims a where a.checkout_session_id=x.checkout_session_id or a.payment_intent_id=x.payment_intent_id)
 order by x.queued_at,x.checkout_session_id limit 1 for update of x skip locked;
 if not found then return jsonb_build_object('state','no_order');end if;
 insert into ks_auto_execution_gateway.claims(checkout_session_id,payment_intent_id,owner_id)
 values(q.checkout_session_id,q.payment_intent_id,q.user_id) on conflict do nothing returning * into c;
 if not found then return jsonb_build_object('state','requires_review');end if;
 return jsonb_build_object('state','claimed_no_dispatch','claimId',c.claim_id,'sessionId',c.checkout_session_id,'paymentIntentId',c.payment_intent_id,'ownerId',c.owner_id,'mayDispatch',false);
end $function$
;


CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.read_policy(p_claim uuid, p_reseller text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c ks_auto_execution_gateway.claims%rowtype; p ks_auto_execution_gateway.dispatch_policy%rowtype; used numeric; orders bigint; pub record; t timestamptz; day_start timestamptz;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 t:=clock_timestamp();
 if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>t) then return null;end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found then return null;end if;
 select * into p from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_reseller and enabled and valid_until>t;
 if not found or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=p.sponsor_id) or not exists(select 1 from auth.users where id=p.sponsor_id and email_confirmed_at is not null and is_anonymous is false and (banned_until is null or banned_until<=t)) then return null;end if;
 if p.scope='public_catalog_v1' then
  select * into pub from ks_auto_execution_gateway.public_catalog_order(c.checkout_session_id)
  where owner_id=c.owner_id and reseller_id=p.reseller_id and policy_revision=p.revision;
  if not found then return null;end if;
  select used_units,used_orders into used,orders from ks_auto_execution_gateway.public_catalog_budget(p.reseller_id,pub.owner_id,pub.request_id);
  return jsonb_build_object('policy',jsonb_build_object('enabled',true,'scope','public_catalog_v1',
    'maxOrderUnits',p.max_order_units::text,'maxDailyUnits',p.max_daily_units::text,'minimumReserveUnits',p.min_reserve_units::text,'maxDailyOrders',p.max_daily_orders,
    'approvedPackageId',pub.package_id,'approvedPackageFingerprint',pub.package_fingerprint,'approvedCostUnits',pub.cost_units::text),
    'budget',jsonb_build_object('includesUncertain',true,'reservedAndSpentUnits',used::text,'reservedAndSpentOrders',orders),
    'sponsorId',p.sponsor_id,'revision',p.revision,'validUntil',floor(extract(epoch from p.valid_until)*1000),'packageId',pub.package_id,'packageFingerprint',pub.package_fingerprint);
 end if;
 if p.scope<>'designated_bronze_v1' or ks_auto_execution_gateway.has_public_checkout_hold(c.checkout_session_id) then return null;end if;
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 select coalesce(sum(l.cost_units),0),count(*) into used,orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id)
 where l.reseller_id=p.reseller_id and (l.authorized_at>=day_start or a.state<>'credentials_ready' or a.updated_at>=day_start);
 return jsonb_build_object('policy',jsonb_build_object('enabled',true,'maxOrderUnits',p.max_order_units::text,'maxDailyUnits',p.max_daily_units::text,'minimumReserveUnits',p.min_reserve_units::text,'maxDailyOrders',p.max_daily_orders),
 'budget',jsonb_build_object('includesUncertain',true,'reservedAndSpentUnits',used::text,'reservedAndSpentOrders',orders),'sponsorId',p.sponsor_id,'revision',p.revision,'validUntil',floor(extract(epoch from p.valid_until)*1000),'packageId',p.package_id,'packageFingerprint',p.package_fingerprint);
end $function$
;


CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.begin_claim(p_claim_id uuid, p_attempt_id uuid, p_attempt_token uuid, p_owner uuid, p_digest text, p_policy_revision uuid, p_approval_hash text, p_approval_expires timestamp with time zone, p_balance bigint, p_verified_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype;
 t timestamptz; day_start timestamptz; used_units numeric; used_orders bigint; pub record; budget record;
begin
 if session_user <> 'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if current_setting('transaction_isolation') <> 'read committed' then return false;end if;
 perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp() for share;
 if not found then return false;end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim_id and owner_id=p_owner for update;
 if not found then return false;end if;
 -- Lock order matches the existing payment and completion functions.
 perform 1 from public.profiles where id=p_owner for update;
 if not found then return false;end if;
 perform 1 from public.ks_payment_receipts r join public.ks_setup_order_queue q using(checkout_session_id)
 where r.checkout_session_id=c.checkout_session_id and r.payment_intent_id=c.payment_intent_id
 and r.user_id=c.owner_id and r.livemode is true and r.activated is false and r.expires_at is null
 and r.currency='usd' and (
   (r.tier='bronze' and r.connections=1 and r.duration_days=30 and r.amount_cents=2000
     and not ks_auto_execution_gateway.has_public_checkout_hold(r.checkout_session_id))
   or exists(select 1 from ks_auto_execution_gateway.public_catalog_order(r.checkout_session_id) p
     where (p.owner_id,p.tier,p.connections,p.duration_days,p.price_cents)=(r.user_id,r.tier,r.connections,r.duration_days,r.amount_cents))
 )
 and q.fulfillment_status='awaiting_activation'
 and (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is not distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 for update of r;
 if not found then return false;end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt_id and user_id=p_owner for update;
 if not found or a.checkout_session_id is distinct from c.checkout_session_id or a.payment_intent_id is distinct from c.payment_intent_id
 or a.claim_token is distinct from p_attempt_token or a.binding_hash is distinct from p_digest
 or a.state is distinct from 'reserved' then return false;end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=a.reseller_id for update;
 if not found or cfg.enabled is distinct from true or cfg.revision is distinct from p_policy_revision
 then return false;end if;
 if cfg.scope='public_catalog_v1' then
  select * into pub from ks_auto_execution_gateway.public_catalog_order(c.checkout_session_id)
  where owner_id=c.owner_id and reseller_id=cfg.reseller_id and policy_revision=cfg.revision;
  if not found or (pub.package_id,pub.package_fingerprint,pub.cost_units,pub.months,pub.connections)
    is distinct from (a.package_id,a.package_fingerprint,a.credit_cost_units,a.package_months,a.connections) then return false;end if;
 elsif cfg.scope<>'designated_bronze_v1' or ks_auto_execution_gateway.has_public_checkout_hold(c.checkout_session_id)
   or cfg.package_id is distinct from a.package_id or cfg.package_fingerprint is distinct from a.package_fingerprint
   or a.package_months<>1 or a.connections<>1 then return false;end if;
 t:=clock_timestamp();
 if cfg.valid_until<=t or p_verified_at is null or p_verified_at>t or p_verified_at<t-interval '30 seconds'
 or p_approval_expires is null or p_approval_expires<=t or p_approval_expires>least(t+interval '2 minutes',cfg.valid_until)
 or p_approval_hash is null or p_approval_hash !~ '^[a-f0-9]{64}$'
 or p_balance is null or p_balance>1000000000000 or p_balance::numeric<a.credit_cost_units::numeric+cfg.min_reserve_units
 or a.credit_cost_units>cfg.max_order_units then return false;end if;
 if not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=cfg.sponsor_id) then return false;end if;
 if not exists(select 1 from auth.users where id=cfg.sponsor_id and email_confirmed_at is not null and is_anonymous is false and (banned_until is null or banned_until<=t)) then return false;end if;
 if exists(select 1 from ks_auto_execution_gateway.dispatch_ledger where claim_id=p_claim_id or attempt_id=p_attempt_id or approval_hash=p_approval_hash) then return false;end if;
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 -- Automatic spending cap only; unresolved attempts carry forward. Shared
 -- reseller exclusion still prevents overlapping manual/provider work.
 select coalesce(sum(l.cost_units),0),count(*) into used_units,used_orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts v using(attempt_id)
 where l.reseller_id=a.reseller_id and (l.authorized_at>=day_start or v.state<>'credentials_ready' or v.updated_at>=day_start);
 if cfg.scope='public_catalog_v1' then
   select * into budget from ks_auto_execution_gateway.public_catalog_budget(a.reseller_id,pub.owner_id,pub.request_id);
   used_units:=budget.used_units;used_orders:=budget.used_orders;
   if p_balance::numeric<budget.outstanding_units+a.credit_cost_units+cfg.min_reserve_units then return false;end if;
 end if;
 if used_units+a.credit_cost_units>cfg.max_daily_units or used_orders>=cfg.max_daily_orders then return false;end if;
 -- Existing begin RPC locks profile, receipt, attempt and the seven-way
 -- reseller dispatch guard; failures roll back the entire transaction.
 if public.ks_begin_live_provisioning(p_attempt_id,p_attempt_token,p_owner,p_digest,cfg.sponsor_id,p_approval_hash,p_approval_expires,a.credit_cost_units,p_balance) is distinct from true then return false;end if;
 insert into ks_auto_execution_gateway.dispatch_ledger(claim_id,attempt_id,reseller_id,policy_revision,sponsor_id,approval_hash,cost_units)
 values(p_claim_id,p_attempt_id,a.reseller_id,cfg.revision,cfg.sponsor_id,p_approval_hash,a.credit_cost_units);
 return true;
end $function$
;


CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.invoke_claim(p_claim_id uuid, p_operation text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype; ledger ks_auto_execution_gateway.dispatch_ledger%rowtype;
 d public.ks_live_reseller_dispatches%rowtype; pub record;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if current_setting('transaction_isolation')<>'read committed' or p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>18000 then raise exception 'invalid_automatic_gateway_request';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim_id for update;
 if not found then raise exception 'automatic_claim_required';end if;
 if p_operation='reserve' then
  perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp() for share;
  if not found then raise exception 'automatic_gateway_locked';end if;
  if (p_args->>'p_owner')::uuid is distinct from c.owner_id or p_args->>'p_session' is distinct from c.checkout_session_id or p_args->>'p_intent' is distinct from c.payment_intent_id then raise exception 'automatic_claim_binding_required';end if;
  select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_args->>'p_reseller' for share;
  if not found or cfg.enabled is distinct from true or cfg.valid_until<=clock_timestamp()
  or (p_args->>'p_cost')::bigint is null or (p_args->>'p_cost')::bigint not between 1 and cfg.max_order_units
  or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=cfg.sponsor_id)
  then raise exception 'automatic_policy_binding_required';end if;
  if cfg.scope='public_catalog_v1' then
   select * into pub from ks_auto_execution_gateway.public_catalog_order(c.checkout_session_id)
    where owner_id=c.owner_id and reseller_id=cfg.reseller_id and policy_revision=cfg.revision;
   if not found or (pub.package_id,pub.package_fingerprint,pub.cost_units,pub.months,pub.connections)
    is distinct from (p_args->>'p_package',p_args->>'p_fingerprint',(p_args->>'p_cost')::bigint,(p_args->>'p_months')::integer,(p_args->>'p_connections')::integer)
   then raise exception 'automatic_public_package_binding_required';end if;
  elsif cfg.scope<>'designated_bronze_v1' or ks_auto_execution_gateway.has_public_checkout_hold(c.checkout_session_id)
   or cfg.package_id is distinct from p_args->>'p_package' or cfg.package_fingerprint is distinct from p_args->>'p_fingerprint'
   or (p_args->>'p_months')::integer is distinct from 1 or (p_args->>'p_connections')::integer is distinct from 1
  then raise exception 'automatic_policy_binding_required';end if;
  return to_jsonb(public.ks_reserve_live_provisioning((p_args->>'p_attempt')::uuid,c.owner_id,c.checkout_session_id,c.payment_intent_id,p_args->>'p_digest',p_args->>'p_reseller',p_args->>'p_package',(p_args->>'p_months')::integer,(p_args->>'p_connections')::integer,(p_args->>'p_cost')::bigint,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),p_args->>'p_fingerprint',p_args->'p_envelope',p_args->>'p_username_hash'));
 end if;
 select * into a from public.ks_live_provisioning_attempts where checkout_session_id=c.checkout_session_id and payment_intent_id=c.payment_intent_id and user_id=c.owner_id;
 if not found then raise exception 'automatic_attempt_required';end if;
 if p_operation='load' then
  if (p_args->>'p_attempt')::uuid is distinct from a.attempt_id or (p_args->>'p_owner')::uuid is distinct from c.owner_id then raise exception 'automatic_attempt_binding_required';end if;
  return public.ks_load_live_provisioning(a.attempt_id,c.owner_id);
 end if;
 select * into ledger from ks_auto_execution_gateway.dispatch_ledger where claim_id=p_claim_id and attempt_id=a.attempt_id;
 if not found then raise exception 'automatic_dispatch_ledger_required';end if;
 if p_operation='check_dispatch' then
  -- Final gate just before provider transport. No new permission or retry.
  select * into d from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id;
  if not found or a.state<>'dispatching' or d.approval_hash<>ledger.approval_hash or d.approval_expires_at<=clock_timestamp() then return 'false'::jsonb;end if;
  return to_jsonb(exists(select 1 from ks_auto_execution_gateway.control k,ks_auto_execution_gateway.dispatch_policy p,ks_live_execution_gateway.execution_control e,auth.users u
   where k.singleton and k.enabled and k.enabled_until>clock_timestamp() and p.reseller_id=a.reseller_id and p.enabled and p.valid_until>clock_timestamp()
   and p.revision=ledger.policy_revision and p.sponsor_id=ledger.sponsor_id and e.singleton and e.operator_id=p.sponsor_id
   and (
     (p.scope='designated_bronze_v1' and not ks_auto_execution_gateway.has_public_checkout_hold(c.checkout_session_id)
       and (p.package_id,p.package_fingerprint)=(a.package_id,a.package_fingerprint))
     or (p.scope='public_catalog_v1' and exists(select 1 from ks_auto_execution_gateway.public_catalog_order(c.checkout_session_id) z
       where (z.owner_id,z.reseller_id,z.policy_revision,z.package_id,z.package_fingerprint,z.cost_units,z.months,z.connections)
       =(a.user_id,a.reseller_id,p.revision,a.package_id,a.package_fingerprint,a.credit_cost_units,a.package_months,a.connections)))
   )
   and u.id=p.sponsor_id and u.email_confirmed_at is not null and u.is_anonymous is false and (u.banned_until is null or u.banned_until<=clock_timestamp())));
 end if;
 -- After uncertain dispatch or provider success, allow only claim-bound
 -- reconciliation/recording even when new spending is switched off.
 if p_operation='complete' then
  if (p_args->>'p_attempt_id')::uuid is distinct from a.attempt_id or (p_args->>'p_claim_token')::uuid is distinct from a.claim_token or (p_args->>'p_owner')::uuid is distinct from c.owner_id then raise exception 'automatic_attempt_binding_required';end if;
  return public.ks_commit_live_paid_setup(a.attempt_id,a.claim_token,p_args->>'p_username');
 end if;
 if (p_args->>'p_attempt')::uuid is distinct from a.attempt_id or (p_args->>'p_claim')::uuid is distinct from a.claim_token or (p_args->>'p_owner')::uuid is distinct from c.owner_id then raise exception 'automatic_attempt_binding_required';end if;
 if p_operation='verify' then
  return to_jsonb(public.ks_verify_live_provisioning(a.attempt_id,a.claim_token,c.owner_id,p_args->>'p_line',p_args->>'p_reseller',p_args->>'p_package',(p_args->>'p_connections')::integer,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),(p_args->>'p_expires')::timestamptz));
 elsif p_operation='uncertain' then
  return to_jsonb(public.ks_uncertain_live_provisioning(a.attempt_id,a.claim_token,c.owner_id));
 end if;
 raise exception using errcode='42501',message='unsupported_automatic_gateway_operation';
end $function$
;


CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.notify_claim(p_claim uuid, p_operation text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c ks_auto_execution_gateway.claims%rowtype; r public.ks_payment_receipts%rowtype;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>4096 then raise exception 'automatic_notification_denied';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found or p_args->>'p_session' is distinct from c.checkout_session_id or not exists(select 1 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id) where l.claim_id=c.claim_id and a.checkout_session_id=c.checkout_session_id and a.user_id=c.owner_id and a.payment_intent_id=c.payment_intent_id and a.state='credentials_ready') then raise exception 'automatic_notification_denied';end if;
 if p_operation='prepare' then
  select * into r from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id
    and user_id=c.owner_id and payment_intent_id=c.payment_intent_id and livemode and not activated and expires_at is null;
  if not found or (p_args->>'p_owner')::uuid is distinct from c.owner_id or p_args->>'p_intent' is distinct from c.payment_intent_id
    or (p_args->>'p_amount')::int is distinct from r.amount_cents or p_args->>'p_tier' is distinct from r.tier
    or (p_args->>'p_connections')::int is distinct from r.connections then raise exception 'automatic_notification_denied';end if;
  if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp()) then return jsonb_build_object('status','not_ready');end if;
  return public.ks_prepare_verified_live_confirmation(c.checkout_session_id,c.owner_id,c.payment_intent_id,r.amount_cents,r.tier,r.connections);
 elsif p_operation='finish' then
  return public.ks_finish_live_confirmation(c.checkout_session_id,p_args->>'p_email_id');
 end if;
 raise exception 'automatic_notification_denied';
end $function$
;
-- Explicitly retain the locked worker/API grant boundary upon installation.
revoke all on function ks_auto_execution_gateway.claim_next() from public,anon,authenticated,service_role,ks_auto_order_worker;
revoke all on function ks_auto_execution_gateway.read_policy(uuid,text) from public,anon,authenticated,service_role,ks_auto_order_worker;
revoke all on function ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz) from public,anon,authenticated,service_role,ks_auto_order_worker;
revoke all on function ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb) from public,anon,authenticated,service_role,ks_auto_order_worker;
revoke all on function ks_auto_execution_gateway.notify_claim(uuid,text,jsonb) from public,anon,authenticated,service_role,ks_auto_order_worker;
commit;
