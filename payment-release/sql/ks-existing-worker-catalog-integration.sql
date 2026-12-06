-- Consolidated replacement of the existing automatic worker gateway for all 20 catalog entries.
-- No grants, policy activation, package approvals or new spending. Requires locked controls.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled)
 or not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled)
 then raise exception 'locked_controls_required';end if;
end $$;
create or replace function ks_auto_execution_gateway.read_package_policy(p_claim uuid,p_reseller text)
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

create or replace function ks_auto_execution_gateway.claim_next() returns jsonb
language plpgsql security definer set search_path='' as $$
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
 join ks_auto_execution_gateway.verified_package_catalog k on k.tier=x.tier and k.connections=x.connections and k.price_cents=x.amount_cents
 join ks_auto_execution_gateway.package_approval pa on pa.package_id=k.package_id and pa.fingerprint=k.fingerprint and pa.cost_units=k.cost_units and pa.enabled
 join ks_auto_execution_gateway.dispatch_policy p on p.reseller_id=pa.reseller_id and p.revision=pa.policy_revision and p.enabled and p.valid_until>clock_timestamp() and p.max_order_units>=k.cost_units
 where x.livemode is true and x.fulfillment_status='awaiting_activation'
 and x.duration_days=case k.months when 1 then 30 when 3 then 90 when 6 then 180 when 12 then 365 end and x.currency='usd'
 and exists(select 1 from ks_live_execution_gateway.execution_control e join auth.users u on u.id=e.operator_id where e.singleton and not e.enabled and e.operator_id=p.sponsor_id and u.email_confirmed_at is not null and u.is_anonymous=false and (u.banned_until is null or u.banned_until<=clock_timestamp()))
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
end $$;

create or replace function ks_auto_execution_gateway.begin_claim(
 p_claim_id uuid,p_attempt_id uuid,p_attempt_token uuid,p_owner uuid,
 p_digest text,p_policy_revision uuid,p_approval_hash text,
 p_approval_expires timestamptz,p_balance bigint,p_verified_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype; pkg ks_auto_execution_gateway.verified_package_catalog%rowtype;
 t timestamptz; day_start timestamptz; used_units numeric; used_orders bigint;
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
 select k.* into pkg from public.ks_payment_receipts r join public.ks_setup_order_queue q using(checkout_session_id)
 join ks_auto_execution_gateway.verified_package_catalog k on k.tier=r.tier and k.connections=r.connections and k.price_cents=r.amount_cents
 where r.checkout_session_id=c.checkout_session_id and r.payment_intent_id=c.payment_intent_id
 and r.user_id=c.owner_id and r.livemode is true and r.activated is false and r.expires_at is null
 and r.duration_days=case k.months when 1 then 30 when 3 then 90 when 6 then 180 when 12 then 365 end and r.currency='usd'
 and q.fulfillment_status='awaiting_activation'
 and (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is not distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 for update of r;
 if not found then return false;end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt_id and user_id=p_owner for update;
 if not found or a.checkout_session_id is distinct from c.checkout_session_id or a.payment_intent_id is distinct from c.payment_intent_id
 or a.claim_token is distinct from p_attempt_token or a.binding_hash is distinct from p_digest
 or a.state is distinct from 'reserved' or a.package_months is distinct from pkg.months or a.connections is distinct from pkg.connections
 or a.package_id is distinct from pkg.package_id or a.package_fingerprint is distinct from pkg.fingerprint or a.credit_cost_units is distinct from pkg.cost_units then return false;end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=a.reseller_id for update;
 if not found or cfg.enabled is distinct from true or cfg.revision is distinct from p_policy_revision
 then return false;end if;
 perform 1 from ks_auto_execution_gateway.package_approval pa where pa.reseller_id=cfg.reseller_id and pa.policy_revision=cfg.revision and pa.package_id=pkg.package_id and pa.fingerprint=pkg.fingerprint and pa.cost_units=pkg.cost_units and pa.enabled for share;
 if not found then return false;end if;
 t:=clock_timestamp();
 if cfg.valid_until<=t or p_verified_at is null or p_verified_at>t or p_verified_at<t-interval '30 seconds'
 or p_approval_expires is null or p_approval_expires<=t or p_approval_expires>least(t+interval '2 minutes',cfg.valid_until)
 or p_approval_hash is null or p_approval_hash !~ '^[a-f0-9]{64}$'
 or p_balance is null or p_balance>1000000000000 or p_balance::numeric<a.credit_cost_units::numeric+cfg.min_reserve_units
 or a.credit_cost_units>cfg.max_order_units then return false;end if;
 if not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled and operator_id=cfg.sponsor_id) then return false;end if;
 if not exists(select 1 from auth.users where id=cfg.sponsor_id and email_confirmed_at is not null and is_anonymous is false and (banned_until is null or banned_until<=t)) then return false;end if;
 if exists(select 1 from ks_auto_execution_gateway.dispatch_ledger where claim_id=p_claim_id or attempt_id=p_attempt_id or approval_hash=p_approval_hash) then return false;end if;
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 -- Automatic spending cap only; unresolved attempts carry forward. Shared
 -- reseller exclusion still prevents overlapping manual/provider work.
 select coalesce(sum(l.cost_units),0),count(*) into used_units,used_orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts v using(attempt_id)
 where l.reseller_id=a.reseller_id and (l.authorized_at>=day_start or v.state<>'credentials_ready' or v.updated_at>=day_start);
 if used_units+a.credit_cost_units>cfg.max_daily_units or used_orders>=cfg.max_daily_orders then return false;end if;
 -- Existing begin RPC locks profile, receipt, attempt and the seven-way
 -- reseller dispatch guard; failures roll back the entire transaction.
 if public.ks_begin_live_provisioning(p_attempt_id,p_attempt_token,p_owner,p_digest,cfg.sponsor_id,p_approval_hash,p_approval_expires,a.credit_cost_units,p_balance) is distinct from true then return false;end if;
 insert into ks_auto_execution_gateway.dispatch_ledger(claim_id,attempt_id,reseller_id,policy_revision,sponsor_id,approval_hash,cost_units)
 values(p_claim_id,p_attempt_id,a.reseller_id,cfg.revision,cfg.sponsor_id,p_approval_hash,a.credit_cost_units);
 return true;
end $$;

create or replace function ks_auto_execution_gateway.invoke_claim(p_claim_id uuid,p_operation text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype; ledger ks_auto_execution_gateway.dispatch_ledger%rowtype;
 d public.ks_live_reseller_dispatches%rowtype; policy_record jsonb;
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
  if not found or cfg.enabled is distinct from true or cfg.valid_until<=clock_timestamp() then raise exception 'automatic_policy_binding_required';end if;
  policy_record:=ks_auto_execution_gateway.read_package_policy(p_claim_id,cfg.reseller_id);
  if policy_record is null or policy_record->>'revision' is distinct from cfg.revision::text or policy_record->>'packageId' is distinct from p_args->>'p_package'
  or policy_record->>'packageFingerprint' is distinct from p_args->>'p_fingerprint' or (policy_record->>'months')::integer is distinct from (p_args->>'p_months')::integer
  or (policy_record->>'connections')::integer is distinct from (p_args->>'p_connections')::integer or (policy_record->>'packageCostUnits')::bigint is distinct from (p_args->>'p_cost')::bigint
  then raise exception 'automatic_policy_binding_required';end if;
  perform 1 from ks_auto_execution_gateway.package_approval pa where pa.reseller_id=cfg.reseller_id and pa.policy_revision=cfg.revision and pa.package_id=policy_record->>'packageId' and pa.enabled for share;
  if not found then raise exception 'automatic_policy_binding_required';end if;
  return to_jsonb(public.ks_reserve_live_provisioning((p_args->>'p_attempt')::uuid,c.owner_id,c.checkout_session_id,c.payment_intent_id,p_args->>'p_digest',p_args->>'p_reseller',p_args->>'p_package',(policy_record->>'months')::integer,(policy_record->>'connections')::integer,(policy_record->>'packageCostUnits')::bigint,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),p_args->>'p_fingerprint',p_args->'p_envelope',p_args->>'p_username_hash'));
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
   and p.revision=ledger.policy_revision and p.sponsor_id=ledger.sponsor_id and e.singleton and not e.enabled and e.operator_id=p.sponsor_id
   and exists(select 1 from ks_auto_execution_gateway.package_approval pa join ks_auto_execution_gateway.verified_package_catalog k on k.package_id=pa.package_id and k.fingerprint=pa.fingerprint and k.cost_units=pa.cost_units where pa.reseller_id=p.reseller_id and pa.policy_revision=p.revision and pa.enabled and k.package_id=a.package_id and k.fingerprint=a.package_fingerprint and k.cost_units=a.credit_cost_units and k.cost_units=ledger.cost_units and k.months=a.package_months and k.connections=a.connections)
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
end $$;

create or replace function ks_auto_execution_gateway.notify_claim(p_claim uuid,p_operation text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; r public.ks_payment_receipts%rowtype;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>4096 then raise exception 'automatic_notification_denied';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found or p_args->>'p_session' is distinct from c.checkout_session_id or not exists(select 1 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id) where l.claim_id=c.claim_id and a.checkout_session_id=c.checkout_session_id and a.user_id=c.owner_id and a.payment_intent_id=c.payment_intent_id and a.state='credentials_ready') then raise exception 'automatic_notification_denied';end if;
 if p_operation='prepare' then
  select x.* into r from public.ks_payment_receipts x join ks_auto_execution_gateway.verified_package_catalog k on k.tier=x.tier and k.connections=x.connections and k.price_cents=x.amount_cents where x.checkout_session_id=c.checkout_session_id and x.payment_intent_id=c.payment_intent_id and x.user_id=c.owner_id and x.livemode is true and x.activated is false and x.expires_at is null;
  if not found or (p_args->>'p_owner')::uuid is distinct from c.owner_id or p_args->>'p_intent' is distinct from c.payment_intent_id or (p_args->>'p_amount')::int is distinct from r.amount_cents or p_args->>'p_tier' is distinct from r.tier or (p_args->>'p_connections')::int is distinct from r.connections then raise exception 'automatic_notification_denied';end if;
  if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp()) then return jsonb_build_object('status','not_ready');end if;
  return public.ks_prepare_verified_live_confirmation(c.checkout_session_id,c.owner_id,c.payment_intent_id,r.amount_cents,r.tier,r.connections);
 elsif p_operation='finish' then
  return public.ks_finish_live_confirmation(c.checkout_session_id,p_args->>'p_email_id');
 end if;
 raise exception 'automatic_notification_denied';
end $$;
revoke all on all functions in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_live_order_worker,ks_saved_order_worker;
commit;
