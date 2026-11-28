-- DRAFT ONLY. Original connected claim trigger with scoped prospective consent exception.
-- Do not install or grant access. Separate tested trusted worker role still required.
begin;
-- DRAFT ONLY. Never execute on connected Supabase before isolated native acceptance.
-- No grant, no policy, no authorization row and no provider operation.
create table ks_recovery_review_private.saved_order_review_authorizations(
 policy_id uuid primary key references public.ks_setup_review_policies(policy_id) on delete restrict,
 checkout_session_id text not null unique references public.ks_payment_receipts(checkout_session_id) on delete restrict check(checkout_session_id ~ '^cs_test_[A-Za-z0-9]+$' and length(checkout_session_id)<=200),
 user_id uuid not null unique references auth.users(id) on delete restrict,
 payment_intent_id text not null unique check(payment_intent_id ~ '^pi_[A-Za-z0-9]+$' and length(payment_intent_id)<=200),
 request_id uuid not null unique,
 return_origin text not null check(return_origin ~ '^https://kristalstreams-[a-z0-9]+-djudge47-7683s-projects[.]vercel[.]app$'),
 approver_id uuid not null references auth.users(id) on delete restrict,
 approval_hash text not null unique check(approval_hash ~ '^[a-f0-9]{64}$'),
 reseller_id text not null check(reseller_id ~ '^[1-9][0-9]{0,14}$'),
 package_id text not null check(package_id='2'),
 package_fingerprint text not null check(package_fingerprint ~ '^[a-f0-9]{64}$'),
 approved_at timestamptz not null,
 expires_at timestamptz not null,
 check(user_id<>approver_id and expires_at>approved_at and expires_at<=approved_at+interval '1 hour')
);
alter table ks_recovery_review_private.saved_order_review_authorizations enable row level security;
revoke all on table ks_recovery_review_private.saved_order_review_authorizations from public,anon,authenticated,service_role;
create function ks_recovery_review_private.guard_saved_order_authorization() returns trigger language plpgsql security invoker set search_path='' as $scope$
begin raise exception 'saved_order_authorization_is_immutable'; end; $scope$;
revoke all on function ks_recovery_review_private.guard_saved_order_authorization() from public,anon,authenticated,service_role;
create trigger guard_saved_order_authorization before update or delete on ks_recovery_review_private.saved_order_review_authorizations
for each row execute function ks_recovery_review_private.guard_saved_order_authorization();

CREATE OR REPLACE FUNCTION public.ks_guard_setup_review_claim()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  profile public.profiles%rowtype;
  receipt public.ks_payment_receipts%rowtype;
  queued public.ks_setup_order_queue%rowtype;
  policy public.ks_setup_review_policies%rowtype;
  package public.ks_setup_review_packages%rowtype;
  intent public.ks_setup_purchase_intents%rowtype;
  budget public.ks_setup_review_budgets%rowtype;
  slots integer;
  saved_scope ks_recovery_review_private.saved_order_review_authorizations%rowtype;
  scoped boolean;
begin

  if tg_op<>'INSERT' then
    raise exception 'setup_review_claim_is_immutable';
  end if;

  select * into profile
  from public.profiles
  where id=new.user_id for update;

  if not found
  or profile.subscription_status is distinct from 'inactive'
  or profile.active_connections is distinct from 0
  or profile.subscription_expires_at is not null then
    raise exception 'new_customer_review_required';
  end if;

  if public.ks_assert_preview_new_customer(new.user_id)
  is distinct from true then
    raise exception 'new_customer_review_required';
  end if;

  if exists(
    select 1 from public.ks_setup_review_claims
    where user_id=new.user_id
  ) then
    raise exception 'customer_review_claim_exists';
  end if;

  select * into receipt
  from public.ks_payment_receipts
  where checkout_session_id=new.checkout_session_id
  for update;

  select * into queued
  from public.ks_setup_order_queue
  where checkout_session_id=new.checkout_session_id
  for update;

  if receipt.checkout_session_id is null
  or queued.checkout_session_id is null
  or receipt.user_id is distinct from new.user_id
  or receipt.payment_intent_id is distinct from new.payment_intent_id
  or receipt.activated is distinct from false
  or receipt.expires_at is not null
  or queued.fulfillment_status is distinct from 'awaiting_activation'
  or (
    queued.payment_intent_id,queued.user_id,
    queued.livemode,queued.tier,queued.connections,
    queued.duration_days,queued.amount_cents,queued.currency
  ) is distinct from (
    receipt.payment_intent_id,receipt.user_id,
    receipt.livemode,receipt.tier,receipt.connections,
    receipt.duration_days,receipt.amount_cents,receipt.currency
  ) then
    raise exception 'verified_pending_review_order_required';
  end if;

  select * into policy
  from public.ks_setup_review_policies
  where policy_id=new.policy_id for share;

  if not found then raise exception 'current_review_policy_required'; end if;
  select * into saved_scope from ks_recovery_review_private.saved_order_review_authorizations
    where policy_id=policy.policy_id for share;
  scoped:=found;

  if policy.mode<>'review-only'
  or policy.revoked_at is not null
  or policy.policy_hash is distinct from new.policy_hash
  or policy.environment is distinct from new.environment
  or policy.reseller_id is distinct from new.reseller_id
  or receipt.livemode is distinct from
    (policy.environment='production')
  or (not scoped and receipt.recorded_at<policy.starts_at)
  or policy.starts_at>clock_timestamp()
  or policy.expires_at<=clock_timestamp() then
    raise exception 'current_review_policy_required';
  end if;

  select * into package
  from public.ks_setup_review_packages
  where policy_id=policy.policy_id
  and tier=receipt.tier
  and connections=receipt.connections;

  if not found
  or package.package_id is distinct from new.package_id
  or package.package_fingerprint
    is distinct from new.package_fingerprint
  or new.cost_units>package.max_cost_units
  or new.cost_units>policy.per_order_units then
    raise exception 'review_package_cost_mismatch';
  end if;

  select * into intent
  from public.ks_setup_purchase_intents
  where checkout_session_id=new.checkout_session_id;

  if not found
  or intent.user_id is distinct from new.user_id
  or intent.kind<>'new_service'
  or intent.new_service_attested is distinct from true
  or intent.source<>'authenticated_checkout'
  or (not scoped and intent.captured_at<policy.starts_at)
  or intent.captured_at>receipt.recorded_at then
    raise exception 'authenticated_new_service_intent_required';
  end if;

  -- A prospective manual authorization is an exception ONLY for its immutable
  -- saved receipt, never for other orders or production. Unscoped policies keep
  -- their original time window and all existing review/budget checks.
  if scoped then
    if policy.environment is distinct from 'preview'
      or receipt.livemode is distinct from false
      or (saved_scope.checkout_session_id,saved_scope.user_id,saved_scope.payment_intent_id,
          saved_scope.reseller_id,saved_scope.package_id,saved_scope.package_fingerprint)
         is distinct from (new.checkout_session_id,new.user_id,new.payment_intent_id,
          new.reseller_id,new.package_id,new.package_fingerprint)
      or (receipt.tier,receipt.connections,receipt.duration_days,receipt.amount_cents,receipt.currency)
        is distinct from ('bronze'::text,1,30,2000,'usd'::text)
      or new.cost_units is distinct from 1000000::bigint
      or policy.per_order_units is distinct from 1000000::bigint
      or policy.daily_limit_units is distinct from 1000000::bigint
      or package.max_cost_units is distinct from 1000000::bigint
      or policy.starts_at is distinct from saved_scope.approved_at
      or policy.expires_at is distinct from saved_scope.expires_at
      or saved_scope.approved_at<receipt.recorded_at
      or saved_scope.approved_at>clock_timestamp()
      or saved_scope.expires_at<=clock_timestamp()
      or saved_scope.expires_at-saved_scope.approved_at>interval '1 hour'
      or saved_scope.approver_id=new.user_id
      or not exists(select 1 from auth.users u where u.id=saved_scope.approver_id
        and lower(btrim(u.email))='djudge47@gmail.com'
        and u.email_confirmed_at is not null and u.is_anonymous is false)
      or not exists(select 1 from public.ks_checkout_requests b
          join public.ks_paid_order_routes s on s.checkout_session_id=b.checkout_session_id
          join auth.users u on u.id=b.user_id
          where b.checkout_session_id=new.checkout_session_id and b.user_id=new.user_id
          and b.request_id=saved_scope.request_id and b.return_origin=saved_scope.return_origin
          and b.binding_version=1 and b.livemode is false and b.kind='new_service'
          and (b.tier,b.connections,b.duration_days,b.amount_cents,b.currency)
             =(receipt.tier,receipt.connections,receipt.duration_days,receipt.amount_cents,receipt.currency)
          and b.bound_at=intent.captured_at and b.bound_at<=receipt.recorded_at
          and extract(epoch from b.bound_at)>=b.created_epoch
          and extract(epoch from b.bound_at)<b.expires_epoch
          and u.is_anonymous is false and u.email_confirmed_at is not null
          and lower(btrim(u.email))=lower(btrim(b.customer_email))
          and lower(btrim(u.email))=lower(btrim(profile.email))
          and s.user_id=new.user_id and s.payment_intent_id=new.payment_intent_id
          and s.livemode is false and s.request_kind='new_service'
          and s.destination='new_service_review' and s.reason='new_service_requested'
          and s.customer_id is null and s.external_id is null
          and s.routed_at>=receipt.recorded_at and s.routed_at<=saved_scope.approved_at)
      or exists(select 1 from public.ks_crm_portal_links l where l.user_id=new.user_id)
      or exists(select 1 from public.ks_preview_provisioning_attempts a
          where a.user_id=new.user_id or a.checkout_session_id=new.checkout_session_id)
    then raise exception 'saved_order_authorization_binding_required'; end if;
  end if;

  if new.utc_day is distinct from
    (clock_timestamp() at time zone 'UTC')::date
  or new.evidence_at>clock_timestamp()
  or new.evidence_at<
    clock_timestamp()-interval '30 seconds'
  or new.state<>'reserved_for_review' then
    raise exception 'fresh_review_evidence_required';
  end if;

  if exists(
    select 1 from public.ks_preview_reseller_dispatches
    where reseller_id=new.reseller_id
  )
  or exists(
    select 1 from public.ks_preview_provisioning_attempts
    where reseller_id=new.reseller_id
    and state in (
      'reserved','dispatching',
      'provider_verified','reconciliation_required'
    )
  ) then
    raise exception 'existing_reseller_work_requires_review';
  end if;

  insert into public.ks_setup_review_reseller_slots(
    reseller_id,claim_id
  )
  values(new.reseller_id,new.claim_id)
  on conflict do nothing;

  get diagnostics slots=row_count;

  if slots<>1 then
    raise exception 'reseller_review_claim_exists';
  end if;

  insert into public.ks_setup_review_budgets(
    reseller_id,utc_day,daily_limit_units
  )
  values(
    new.reseller_id,new.utc_day,policy.daily_limit_units
  )
  on conflict do nothing;

  select * into strict budget
  from public.ks_setup_review_budgets
  where reseller_id=new.reseller_id
  and utc_day=new.utc_day
  for update;

  if budget.spent_units+budget.reserved_units+new.cost_units
  >least(budget.daily_limit_units,policy.daily_limit_units)
  then
    raise exception 'daily_review_credit_limit_reached';
  end if;

  if new.balance_units<
    budget.reserved_units+new.cost_units+policy.min_reserve_units
  then
    raise exception 'review_credit_reserve_required';
  end if;

  if policy.expires_at<=clock_timestamp()
  or new.evidence_at<
    clock_timestamp()-interval '30 seconds'
  or new.utc_day is distinct from
    (clock_timestamp() at time zone 'UTC')::date
  then
    raise exception 'review_expired_while_waiting';
  end if;

  update public.ks_setup_review_budgets
  set reserved_units=reserved_units+new.cost_units
  where reseller_id=new.reseller_id
  and utc_day=new.utc_day;

  return new;

end;
$function$;

commit;
