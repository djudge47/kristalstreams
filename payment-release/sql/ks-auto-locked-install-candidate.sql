-- LOCKED INSTALLATION CANDIDATE. Explicitly review before any production use.
-- Installs only private empty storage and inaccessible gateway definitions.
-- No login, passwords, policy enablement, customer writes or scheduling.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $$begin
 if to_regnamespace('ks_auto_execution_gateway') is not null or exists(select 1 from pg_roles where rolname='ks_auto_order_worker') then raise exception 'automatic_install_requires_clean_namespace';end if;
 if not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled) or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled and operator_id is not null) then raise exception 'existing_controls_must_remain_locked';end if;
 if exists(select 1 from public.ks_live_reseller_dispatches) then raise exception 'existing_dispatch_must_be_reconciled';end if;
end $$;
-- REVIEW CANDIDATE ONLY. Run in a disposable PostgreSQL rehearsal, not production.
-- Dedicated unattended identity; NOLOGIN until independently provisioned and reviewed.
-- No provider dispatch, approval issuance, or human operator impersonation.
create role ks_auto_order_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema ks_auto_execution_gateway;
revoke all on schema ks_auto_execution_gateway from public;
create table ks_auto_execution_gateway.control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 enabled_until timestamptz,
 check(not enabled or enabled_until is not null)
);
insert into ks_auto_execution_gateway.control(singleton) values(true);
create table ks_auto_execution_gateway.claims (
 checkout_session_id text primary key,
 payment_intent_id text unique not null,
 owner_id uuid not null,
 claim_id uuid unique not null default gen_random_uuid(),
 claimed_at timestamptz not null default clock_timestamp()
);
alter table ks_auto_execution_gateway.control enable row level security;
alter table ks_auto_execution_gateway.claims enable row level security;
revoke all on all tables in schema ks_auto_execution_gateway from public,ks_auto_order_worker;
-- Narrow gateway: claim ONE eligible immutable receipt, with no arbitrary user/order input.
-- A claim is NOT spending authority. Fresh Stripe verification and a shared durable
-- credit reservation are still mandatory before any future dispatch gateway.
create function ks_auto_execution_gateway.claim_next() returns jsonb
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
 where x.livemode is true and x.fulfillment_status='awaiting_activation'
 and x.tier='bronze' and x.connections=1 and x.duration_days=30 and x.amount_cents=2000 and x.currency='usd'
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
revoke all on function ks_auto_execution_gateway.claim_next() from public,anon,authenticated,service_role;
-- Grant deliberately omitted from locked installation.
-- Grant deliberately omitted from locked installation.
-- No lease expiration or automatic reclaim: a lost claim response must be reviewed.
-- Integration must reconcile claims with existing manual attempts under shared locks.

-- LOCAL REHEARSAL ONLY; not an installed migration. No login or production grants.
-- Standing-policy sponsor is a real confirmed administrator who approves the
-- policy, NOT a fabricated per-order operator session. Every automated claim
-- records separate provenance. Existing shared reseller exclusion remains active.
create table ks_auto_execution_gateway.dispatch_policy (
 reseller_id text primary key check(reseller_id ~ '^[1-9][0-9]{0,14}$'),
 enabled boolean not null default false,
 sponsor_id uuid not null references auth.users(id),
 revision uuid not null unique default gen_random_uuid(),
 valid_until timestamptz not null,
 package_id text not null check(package_id ~ '^[1-9][0-9]{0,14}$'),
 package_fingerprint text not null check(package_fingerprint ~ '^[a-f0-9]{64}$'),
 max_order_units bigint not null check(max_order_units between 1 and 1000000000000),
 max_daily_units bigint not null check(max_daily_units between 1 and 1000000000000),
 min_reserve_units bigint not null check(min_reserve_units between 0 and 1000000000000),
 max_daily_orders integer not null check(max_daily_orders between 1 and 1000000)
);
create table ks_auto_execution_gateway.dispatch_ledger (
 claim_id uuid primary key references ks_auto_execution_gateway.claims(claim_id),
 attempt_id uuid unique not null references public.ks_live_provisioning_attempts(attempt_id),
 reseller_id text not null,
 policy_revision uuid not null,
 sponsor_id uuid not null,
 approval_hash text not null unique check(approval_hash ~ '^[a-f0-9]{64}$'),
 cost_units bigint not null check(cost_units between 1 and 1000000000000),
 authorized_at timestamptz not null default clock_timestamp()
);
alter table ks_auto_execution_gateway.dispatch_policy enable row level security;
alter table ks_auto_execution_gateway.dispatch_ledger enable row level security;
revoke all on ks_auto_execution_gateway.dispatch_policy,ks_auto_execution_gateway.dispatch_ledger from public,anon,authenticated,service_role,ks_auto_order_worker;
-- The trusted worker must independently re-read Stripe and provider state just
-- before this call. Client-facing routes must never expose these inputs.
-- Uses existing attempt/receipt checks and shared reseller lock via existing begin RPC.
create function ks_auto_execution_gateway.begin_claim(
 p_claim_id uuid,p_attempt_id uuid,p_attempt_token uuid,p_owner uuid,
 p_digest text,p_policy_revision uuid,p_approval_hash text,
 p_approval_expires timestamptz,p_balance bigint,p_verified_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype;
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
 perform 1 from public.ks_payment_receipts r join public.ks_setup_order_queue q using(checkout_session_id)
 where r.checkout_session_id=c.checkout_session_id and r.payment_intent_id=c.payment_intent_id
 and r.user_id=c.owner_id and r.livemode is true and r.activated is false and r.expires_at is null
 and r.tier='bronze' and r.connections=1 and r.duration_days=30 and r.amount_cents=2000 and r.currency='usd'
 and q.fulfillment_status='awaiting_activation'
 and (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is not distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 for update of r;
 if not found then return false;end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt_id and user_id=p_owner for update;
 if not found or a.checkout_session_id is distinct from c.checkout_session_id or a.payment_intent_id is distinct from c.payment_intent_id
 or a.claim_token is distinct from p_attempt_token or a.binding_hash is distinct from p_digest
 or a.state is distinct from 'reserved' or a.package_months<>1 or a.connections<>1 then return false;end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=a.reseller_id for update;
 if not found or cfg.enabled is distinct from true or cfg.revision is distinct from p_policy_revision
 or cfg.package_id is distinct from a.package_id or cfg.package_fingerprint is distinct from a.package_fingerprint then return false;end if;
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
 if used_units+a.credit_cost_units>cfg.max_daily_units or used_orders>=cfg.max_daily_orders then return false;end if;
 -- Existing begin RPC locks profile, receipt, attempt and the seven-way
 -- reseller dispatch guard; failures roll back the entire transaction.
 if public.ks_begin_live_provisioning(p_attempt_id,p_attempt_token,p_owner,p_digest,cfg.sponsor_id,p_approval_hash,p_approval_expires,a.credit_cost_units,p_balance) is distinct from true then return false;end if;
 insert into ks_auto_execution_gateway.dispatch_ledger(claim_id,attempt_id,reseller_id,policy_revision,sponsor_id,approval_hash,cost_units)
 values(p_claim_id,p_attempt_id,a.reseller_id,cfg.revision,cfg.sponsor_id,p_approval_hash,a.credit_cost_units);
 return true;
end $$;
revoke all on function ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz) from public,anon,authenticated,service_role;
-- Grant deliberately omitted from locked installation.
-- Sponsor must equal the existing configured operator. This alone is not proof
-- of standing consent; policy creation must be restricted to an explicit approved
-- administrative operation. Rehearsal only; no production installation.

-- LOCAL REHEARSAL ONLY. Narrow, claim-bound gateway for existing durable store.
-- No LOGIN, real transport, scheduler, or production deployment.
create function ks_auto_execution_gateway.invoke_claim(p_claim_id uuid,p_operation text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype; ledger ks_auto_execution_gateway.dispatch_ledger%rowtype;
 d public.ks_live_reseller_dispatches%rowtype;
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
  if not found or cfg.enabled is distinct from true or cfg.valid_until<=clock_timestamp() or cfg.package_id is distinct from p_args->>'p_package'
  or cfg.package_fingerprint is distinct from p_args->>'p_fingerprint' or (p_args->>'p_months')::integer is distinct from 1
  or (p_args->>'p_connections')::integer is distinct from 1 or (p_args->>'p_cost')::bigint not between 1 and cfg.max_order_units
  or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=cfg.sponsor_id)
  then raise exception 'automatic_policy_binding_required';end if;
  return to_jsonb(public.ks_reserve_live_provisioning((p_args->>'p_attempt')::uuid,c.owner_id,c.checkout_session_id,c.payment_intent_id,p_args->>'p_digest',p_args->>'p_reseller',p_args->>'p_package',1,1,(p_args->>'p_cost')::bigint,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),p_args->>'p_fingerprint',p_args->'p_envelope',p_args->>'p_username_hash'));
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
revoke all on function ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb) from public,anon,authenticated,service_role;
-- Grant deliberately omitted from locked installation.
-- Strip all access including inherited/default grants. No worker execution
-- or even namespace USAGE is granted in the installed locked state.
revoke all on schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_live_order_worker,ks_saved_order_worker,ks_auto_order_worker;
revoke all on all tables in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_live_order_worker,ks_saved_order_worker,ks_auto_order_worker;
revoke all on all functions in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_live_order_worker,ks_saved_order_worker,ks_auto_order_worker;
do $$declare worker record; r record; f record; t record;
begin
 select * into worker from pg_roles where rolname='ks_auto_order_worker';
 if worker.rolcanlogin or worker.rolsuper or worker.rolbypassrls or worker.rolcreaterole or worker.rolcreatedb or worker.rolinherit or worker.rolreplication then raise exception 'unsafe_automatic_role';end if;
 if exists(select 1 from pg_auth_members where roleid=worker.oid or member=worker.oid) then raise exception 'unexpected_automatic_role_membership';end if;
 for r in select rolname from pg_roles where rolname in ('anon','authenticated','service_role','authenticator','ks_live_order_worker','ks_saved_order_worker','ks_auto_order_worker') loop
  if has_schema_privilege(r.rolname,'ks_auto_execution_gateway','USAGE') or has_schema_privilege(r.rolname,'ks_auto_execution_gateway','CREATE') then raise exception 'unexpected_automatic_schema_grant';end if;
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_auto_execution_gateway' loop
   if has_function_privilege(r.rolname,f.oid,'EXECUTE') then raise exception 'unexpected_automatic_execute_grant';end if;
  end loop;
  for t in select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_auto_execution_gateway' and c.relkind='r' loop
   if has_table_privilege(r.rolname,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'unexpected_automatic_table_grant';end if;
  end loop;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_auto_execution_gateway' and c.relkind='r' and c.relrowsecurity)=4 is not true then raise exception 'automatic_rls_incomplete';end if;
 if not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled and enabled_until is null) or exists(select 1 from ks_auto_execution_gateway.dispatch_policy) or exists(select 1 from ks_auto_execution_gateway.claims) or exists(select 1 from ks_auto_execution_gateway.dispatch_ledger) then raise exception 'automatic_controls_not_empty_locked';end if;
end $$;
commit;
