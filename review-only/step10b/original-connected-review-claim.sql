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

  if not found
  or policy.mode<>'review-only'
  or policy.revoked_at is not null
  or policy.policy_hash is distinct from new.policy_hash
  or policy.environment is distinct from new.environment
  or policy.reseller_id is distinct from new.reseller_id
  or receipt.livemode is distinct from
    (policy.environment='production')
  or receipt.recorded_at<policy.starts_at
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
  or intent.captured_at<policy.starts_at
  or intent.captured_at>receipt.recorded_at then
    raise exception 'authenticated_new_service_intent_required';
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
$function$
