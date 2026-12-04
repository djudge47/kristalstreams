-- Approved recovery installation: exact locally tested function definitions.
set local lock_timeout='5s';
set local statement_timeout='30s';
create schema ks_recovery_review_private;
revoke all on schema ks_recovery_review_private from public, anon, authenticated, service_role;
grant usage on schema ks_recovery_review_private to service_role;

create function ks_recovery_review_private.route_sandbox_receipt(p_session text,p_owner uuid,p_intent text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if p_owner is null or p_session is null or length(p_session)>200 or p_session !~ '^cs_test_[A-Za-z0-9]+$'
    or p_intent is null or length(p_intent)>200 or p_intent !~ '^pi_[A-Za-z0-9]+$' then
    raise exception 'sandbox_route_binding_required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_session,73103));
  perform 1 from public.ks_payment_receipts r
    join public.ks_checkout_requests b on b.checkout_session_id=r.checkout_session_id
    join public.ks_setup_purchase_intents i on i.checkout_session_id=r.checkout_session_id
    join auth.users u on u.id=r.user_id
    where r.checkout_session_id=p_session and r.user_id=p_owner and r.payment_intent_id=p_intent
      and r.livemode is false and r.activated is false and r.expires_at is null
      and b.livemode is false and b.binding_version=1 and b.user_id=p_owner
      and (b.tier,b.connections,b.duration_days,b.amount_cents,b.currency)
          =(r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
      and i.user_id=p_owner and i.kind=b.kind and i.source='authenticated_checkout'
      and i.new_service_attested=(b.kind='new_service') and i.captured_at=b.bound_at
      and b.bound_at<=r.recorded_at and extract(epoch from b.bound_at)>=b.created_epoch
      and extract(epoch from b.bound_at)<b.expires_epoch
      and u.email_confirmed_at is not null and u.is_anonymous is false
      and lower(btrim(u.email))=lower(btrim(b.customer_email))
    for share of r;
  if not found then raise exception 'sandbox_route_binding_required'; end if;
  result:=public.ks_route_paid_order(p_session);
  if result->>'ok' is distinct from 'true' or result->>'test_mode' is distinct from 'true'
    or result->>'reference' is distinct from p_session or result->>'account_id' is distinct from p_owner::text then
    raise exception 'sandbox_route_result_mismatch';
  end if;
  return result;
end; $$;
revoke all on function ks_recovery_review_private.route_sandbox_receipt(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function ks_recovery_review_private.route_sandbox_receipt(text,uuid,text) to service_role;

create function public.ks_route_sandbox_receipt(p_session text,p_owner uuid,p_intent text)
returns jsonb language sql security invoker set search_path='' as $$
  select ks_recovery_review_private.route_sandbox_receipt(p_session,p_owner,p_intent);
$$;
revoke all on function public.ks_route_sandbox_receipt(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.ks_route_sandbox_receipt(text,uuid,text) to service_role;