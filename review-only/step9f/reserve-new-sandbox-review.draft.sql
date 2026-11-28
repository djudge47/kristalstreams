-- STAGED DESIGN ONLY. NOT A MIGRATION. DO NOT INSTALL OR GRANT EXECUTE.
-- Runs only under a future separately reviewed internal role; no SECURITY DEFINER.
-- The caller must first verify expanded Stripe settlement and fresh Roomba evidence
-- from trusted server transports. This function cannot verify remote facts by itself.
-- No provisioning attempt, credential generation, dispatch, or provider operation.
begin;
create function ks_recovery_review_private.reserve_new_sandbox_review(
  p_session text,p_owner uuid,p_intent text,p_policy uuid,p_policy_hash text,
  p_reseller text,p_package text,p_fingerprint text,p_cost bigint,p_balance bigint,
  p_day date,p_evidence timestamptz,p_candidate_hash text
) returns jsonb language plpgsql security invoker set search_path='' as $gate$
declare
  r public.ks_payment_receipts%rowtype;
  q public.ks_setup_order_queue%rowtype;
  result jsonb;
begin
  if p_owner is null or p_policy is null or p_session is null or length(p_session)>200
    or p_session !~ '^cs_test_[A-Za-z0-9]+$' or p_intent is null or length(p_intent)>200
    or p_intent !~ '^pi_[A-Za-z0-9]+$'
    or p_policy_hash is null or p_policy_hash !~ '^[a-f0-9]{64}$'
    or p_candidate_hash is null or p_candidate_hash !~ '^[a-f0-9]{64}$'
    or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$'
    or p_reseller is null or p_reseller !~ '^[1-9][0-9]{0,14}$'
    or p_package is null or p_package !~ '^[1-9][0-9]{0,11}$'
    or p_cost is null or p_cost<=0 or p_cost>1000000000000
    or p_balance is null or p_balance<p_cost or p_balance>1000000000000
    or p_day is distinct from (clock_timestamp() at time zone 'UTC')::date
    or p_evidence is null or p_evidence>clock_timestamp()
    or p_evidence<clock_timestamp()-interval '30 seconds'
    or current_setting('transaction_isolation')<>'read committed'
  then raise exception 'sandbox_review_binding_required'; end if;

  -- Same profile -> receipt -> queue ordering as existing review reservation.
  perform 1 from public.profiles where id=p_owner
    and subscription_status='inactive' and active_connections=0
    and subscription_expires_at is null for update;
  if not found then raise exception 'sandbox_new_customer_required'; end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=p_session for update;
  select * into q from public.ks_setup_order_queue where checkout_session_id=p_session for update;
  if r.checkout_session_id is null or q.checkout_session_id is null
    or r.user_id is distinct from p_owner or r.payment_intent_id is distinct from p_intent
    or r.livemode is distinct from false or r.activated is distinct from false or r.expires_at is not null
    or q.fulfillment_status is distinct from 'awaiting_activation'
    or (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
    is distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
    or q.queued_at<r.recorded_at
  then raise exception 'sandbox_pending_receipt_required'; end if;

  -- Never reclassify an immutable manual or renewal route.
  perform 1 from public.ks_paid_order_routes s
    join public.ks_checkout_requests b on b.checkout_session_id=s.checkout_session_id
    join public.ks_setup_purchase_intents i on i.checkout_session_id=s.checkout_session_id
    join auth.users u on u.id=s.user_id
    join public.profiles profile on profile.id=s.user_id
    join public.ks_setup_review_policies pol on pol.policy_id=p_policy
    where s.checkout_session_id=p_session and s.user_id=p_owner and s.payment_intent_id=p_intent
      and s.livemode is false and s.request_kind='new_service'
      and s.destination='new_service_review' and s.reason='new_service_requested'
      and s.customer_id is null and s.external_id is null and s.routed_at>=r.recorded_at
      and b.user_id=p_owner and b.binding_version=1 and b.livemode is false and b.kind='new_service'
      and (b.tier,b.connections,b.duration_days,b.amount_cents,b.currency)
        =(r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
      and i.user_id=p_owner and i.kind='new_service' and i.new_service_attested is true
      and i.source='authenticated_checkout' and i.captured_at=b.bound_at
      and b.bound_at<=r.recorded_at and extract(epoch from b.bound_at)>=b.created_epoch
      and extract(epoch from b.bound_at)<b.expires_epoch
      and u.is_anonymous is false and u.email_confirmed_at is not null
      and u.email_confirmed_at<=clock_timestamp() and nullif(btrim(u.email),'') is not null
      and lower(btrim(u.email))=lower(btrim(b.customer_email))
      and lower(btrim(u.email))=lower(btrim(profile.email))
      and pol.mode='review-only' and pol.environment='preview' and pol.revoked_at is null
      and pol.reseller_id=p_reseller and pol.policy_hash=p_policy_hash
      and pol.starts_at<=to_timestamp(b.created_epoch) and pol.starts_at<=i.captured_at
      and pol.expires_at>clock_timestamp() and pol.expires_at-pol.starts_at<=interval '24 hours'
      and not exists(select 1 from public.ks_crm_portal_links l where l.user_id=p_owner)
      and not exists(select 1 from public.ks_preview_provisioning_attempts a
        where a.user_id=p_owner or a.checkout_session_id=p_session);
  if not found then raise exception 'sandbox_new_service_route_and_policy_required'; end if;
  if public.ks_assert_preview_new_customer(p_owner) is distinct from true
    then raise exception 'sandbox_new_customer_required'; end if;

  -- Existing trigger performs atomic policy/package/budget/freshness and six-slot guard checks.
  -- A future trusted role must be narrowly authorized; current service_role remains denied.
  result:=public.ks_reserve_setup_review(p_session,p_owner,p_policy,p_policy_hash,'preview',
    p_reseller,p_package,p_fingerprint,p_cost,p_balance,p_day,p_evidence,p_candidate_hash);
  if result->>'ok' is distinct from 'true'
    or result->>'reference' is distinct from p_session
    or result->>'state' is distinct from 'reserved_for_review'
    or result->>'may_dispatch' is distinct from 'false'
    or result->>'reserved_units' is distinct from p_cost::text
    or jsonb_typeof(result->'replayed') is distinct from 'boolean'
    or coalesce(result->>'claim_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then raise exception 'sandbox_review_result_mismatch'; end if;
  return jsonb_build_object('state','reserved_for_review','claim_id',result->>'claim_id',
    'replayed',(result->>'replayed')::boolean,'may_dispatch',false);
end; $gate$;
revoke all on function ks_recovery_review_private.reserve_new_sandbox_review(text,uuid,text,uuid,text,text,text,text,bigint,bigint,date,timestamptz,text)
  from public,anon,authenticated,service_role;
commit;
