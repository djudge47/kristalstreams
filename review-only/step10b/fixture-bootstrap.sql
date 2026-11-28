-- Minimal isolated schema only; no connected records or keys.
do $$begin if current_database()<>'ks_disposable_saved_order_test' or current_setting('server_version_num')<>'150014' then raise exception 'disposable_pg15_required'; end if;end$$;
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema ks_recovery_review_private;
create table auth.users(id uuid primary key,email text not null,email_confirmed_at timestamptz,is_anonymous boolean not null);
create table public.profiles(id uuid primary key,email text not null,subscription_status text not null,active_connections integer not null,subscription_expires_at timestamptz);
create table public.ks_roomba_trial_attempts(admin_id uuid);
create table public.ks_preview_paid_fulfillments(user_id uuid);
create table public.iptv_customers(email text);
create table public.ks_crm_portal_links(user_id uuid);
create table public.ks_payment_receipts(checkout_session_id text primary key,payment_intent_id text not null,user_id uuid not null,livemode boolean not null,tier text not null,connections integer not null,duration_days integer not null,amount_cents integer not null,currency text not null,activated boolean not null,expires_at timestamptz,recorded_at timestamptz not null);
create table public.ks_setup_order_queue(checkout_session_id text primary key,payment_intent_id text not null,user_id uuid not null,livemode boolean not null,tier text not null,connections integer not null,duration_days integer not null,amount_cents integer not null,currency text not null,fulfillment_status text not null,queued_at timestamptz not null);
create table public.ks_setup_purchase_intents(checkout_session_id text primary key,user_id uuid not null,kind text not null,new_service_attested boolean not null,source text not null,captured_at timestamptz not null);
create table public.ks_checkout_requests(checkout_session_id text primary key,user_id uuid not null,request_id uuid not null,return_origin text not null,binding_version int not null,livemode boolean not null,kind text not null,tier text not null,connections int not null,duration_days int not null,amount_cents int not null,currency text not null,bound_at timestamptz not null,created_epoch bigint not null,expires_epoch bigint not null,customer_email text not null);
create table public.ks_paid_order_routes(checkout_session_id text primary key,user_id uuid not null,payment_intent_id text not null,livemode boolean not null,request_kind text not null,destination text not null,reason text not null,customer_id uuid,external_id bigint,routed_at timestamptz not null);
create table public.ks_setup_review_policies(policy_id uuid primary key,environment text not null,reseller_id text not null,mode text not null,policy_hash text not null,starts_at timestamptz not null,expires_at timestamptz not null,per_order_units bigint not null,daily_limit_units bigint not null,min_reserve_units bigint not null,revoked_at timestamptz);
create table public.ks_setup_review_packages(policy_id uuid,tier text,connections integer,package_id text not null,package_fingerprint text not null,max_cost_units bigint not null,primary key(policy_id,tier,connections));
create table public.ks_setup_review_claims(claim_id uuid primary key default gen_random_uuid(),checkout_session_id text not null unique,payment_intent_id text not null,user_id uuid not null,policy_id uuid not null,policy_hash text not null,environment text not null,reseller_id text not null,utc_day date not null,package_id text not null,package_fingerprint text not null,cost_units bigint not null,balance_units bigint not null,evidence_at timestamptz not null,candidate_hash text not null,state text not null default 'reserved_for_review',reserved_at timestamptz not null default now());
create table public.ks_setup_review_reseller_slots(reseller_id text primary key,claim_id uuid unique not null);
create table public.ks_setup_review_budgets(reseller_id text,utc_day date,daily_limit_units bigint not null,spent_units bigint not null default 0,reserved_units bigint not null default 0,primary key(reseller_id,utc_day));
create table public.ks_preview_provisioning_attempts(user_id uuid,checkout_session_id text,reseller_id text,state text);
create table public.ks_preview_reseller_dispatches(reseller_id text primary key);
create table public.ks_crm_renewal_reseller_slots(reseller_id text primary key);
create table public.ks_crm_live_renewal_reseller_slots(reseller_id text primary key);
create table public.ks_crm_order_renewal_reseller_slots(reseller_id text primary key);
create table public.ks_paid_renewal_send_reseller_slots(reseller_id text primary key);
CREATE OR REPLACE FUNCTION public.ks_assert_preview_new_customer(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 p public.profiles%rowtype;
begin

 select * into p
 from public.profiles
 where id=p_user_id;

 if not found
 or p.subscription_status='active'
 or p.active_connections<>0
 or p.subscription_expires_at>now()
 then
  raise exception
  'existing_website_access_requires_review';
 end if;

 if exists(
  select 1
  from public.ks_roomba_trial_attempts
  where admin_id=p_user_id
 )
 or exists(
  select 1
  from public.ks_preview_paid_fulfillments
  where user_id=p_user_id
 )
 or exists(
  select 1
  from public.iptv_customers
  where lower(email)=lower(p.email)
 )
 then
  raise exception
  'existing_streaming_access_requires_review';
 end if;

 return true;

end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_guard_reseller_reservation_exclusion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_table_schema<>'public' or tg_table_name not in
    ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots',
     'ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots')
    then raise exception 'unsupported_reseller_reservation_table'; end if;
  if tg_op<>'INSERT' then raise exception 'reseller_reservation_is_immutable'; end if;
  if new.reseller_id is null or new.reseller_id !~ '^[1-9][0-9]{0,14}$' then raise exception 'canonical_reseller_reservation_required'; end if;
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'reseller_reservation_requires_read_committed'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0)) then raise exception 'reseller_reservation_busy'; end if;
  if (tg_table_name<>'ks_preview_reseller_dispatches' and exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_setup_review_reseller_slots' and exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_renewal_reseller_slots' and exists(select 1 from public.ks_crm_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_live_renewal_reseller_slots' and exists(select 1 from public.ks_crm_live_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_order_renewal_reseller_slots' and exists(select 1 from public.ks_crm_order_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_paid_renewal_send_reseller_slots' and exists(select 1 from public.ks_paid_renewal_send_reseller_slots where reseller_id=new.reseller_id))
    then raise exception 'reseller_reserved_for_other_work';end if;return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_reserve_setup_review(p_session_id text, p_user_id uuid, p_policy_id uuid, p_policy_hash text, p_environment text, p_reseller_id text, p_package_id text, p_package_fingerprint text, p_cost_units bigint, p_balance_units bigint, p_utc_day date, p_evidence_at timestamp with time zone, p_candidate_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  claim public.ks_setup_review_claims%rowtype;
  receipt public.ks_payment_receipts%rowtype;
  replayed boolean;
begin

  if p_session_id is null
  or p_user_id is null
  or p_policy_id is null
  or p_evidence_at is null
  or p_cost_units is null
  or p_cost_units<=0
  or p_balance_units is null then
    raise exception 'review_claim_details_required';
  end if;

  perform 1
  from public.profiles
  where id=p_user_id for update;

  if not found then
    raise exception 'review_customer_required';
  end if;

  select * into claim
  from public.ks_setup_review_claims
  where checkout_session_id=p_session_id;

  replayed:=found;

  if replayed then

    if (
      claim.user_id,claim.policy_id,
      claim.policy_hash,claim.environment,
      claim.reseller_id,claim.package_id,
      claim.package_fingerprint,claim.cost_units,
      claim.balance_units,claim.utc_day,
      claim.evidence_at,claim.candidate_hash
    ) is distinct from (
      p_user_id,p_policy_id,
      p_policy_hash,p_environment,
      p_reseller_id,p_package_id,
      p_package_fingerprint,p_cost_units,
      p_balance_units,p_utc_day,
      p_evidence_at,p_candidate_hash
    ) then
      raise exception 'review_claim_binding_changed';
    end if;

  else

    select * into receipt
    from public.ks_payment_receipts
    where checkout_session_id=p_session_id;

    if not found then
      raise exception 'review_receipt_required';
    end if;

    insert into public.ks_setup_review_claims(
      checkout_session_id,payment_intent_id,
      user_id,policy_id,policy_hash,
      environment,reseller_id,utc_day,
      package_id,package_fingerprint,
      cost_units,balance_units,
      evidence_at,candidate_hash
    )
    values(
      p_session_id,receipt.payment_intent_id,
      p_user_id,p_policy_id,p_policy_hash,
      p_environment,p_reseller_id,p_utc_day,
      p_package_id,p_package_fingerprint,
      p_cost_units,p_balance_units,
      p_evidence_at,p_candidate_hash
    )
    returning * into claim;

  end if;

  return jsonb_build_object(
    'ok',true,
    'claim_id',claim.claim_id,
    'state',claim.state,
    'reference',claim.checkout_session_id,
    'reserved_units',claim.cost_units::text,
    'may_dispatch',false,
    'replayed',replayed
  );

end;
$function$;

create trigger ks_reseller_reservation_exclusion before insert or update on public.ks_setup_review_reseller_slots for each row execute function public.ks_guard_reseller_reservation_exclusion();
