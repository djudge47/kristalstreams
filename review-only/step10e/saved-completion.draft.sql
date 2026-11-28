-- DRAFT ONLY. Step 10E after Step 10D. No connected deployment, no grants.
begin;
CREATE OR REPLACE FUNCTION public.ks_guard_reviewed_preview_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c public.ks_setup_review_claims%rowtype;
  a public.ks_preview_provisioning_attempts%rowtype;
  r public.ks_payment_receipts%rowtype;
  q public.ks_setup_order_queue%rowtype;
  f public.ks_preview_paid_fulfillments%rowtype;
  b public.ks_setup_review_budgets%rowtype;
  expected_binding text;
begin
  if tg_op<>'INSERT' then raise exception 'review_completion_is_immutable'; end if;
  select * into c from public.ks_setup_review_claims where claim_id=new.claim_id;
  if not found then raise exception 'review_claim_required'; end if;
  -- Same profile -> receipt -> queue -> claim -> budget order as the wrapper.
  perform 1 from public.profiles where id=c.user_id for update;
  select * into r from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id for update;
  select * into q from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id for update;
  perform 1 from public.ks_setup_review_claims where claim_id=c.claim_id for update;
  select * into a from public.ks_preview_provisioning_attempts where attempt_id=new.attempt_id;
  select * into f from public.ks_preview_paid_fulfillments where attempt_id=new.attempt_id;
  -- Match the established server JSON binding byte-for-byte. jsonb::text would
  -- reorder keys/add spaces and must not replace this canonical encoding.
  expected_binding:=encode(extensions.digest(
    '{"sessionId":'||to_json(r.checkout_session_id)::text||',"ownerId":'||to_json(c.user_id::text)::text
    ||',"intentId":'||to_json(c.payment_intent_id)::text||',"tier":'||to_json(r.tier)::text
    ||',"connections":'||r.connections::text||',"amountCents":'||r.amount_cents::text
    ||',"resellerId":'||to_json(c.reseller_id)::text||',"packageFingerprint":'||to_json(c.package_fingerprint)::text||'}','sha256'),'hex');
  if c.environment is distinct from 'preview' or c.state is distinct from 'reserved_for_review'
    or r.livemode is distinct from false or r.activated is distinct from false or r.expires_at is not null
    or q.fulfillment_status is distinct from 'awaiting_activation'
    or (r.user_id,r.payment_intent_id,r.checkout_session_id) is distinct from (c.user_id,c.payment_intent_id,c.checkout_session_id)
    or (new.user_id,new.checkout_session_id,new.reseller_id,new.utc_day,new.cost_units)
       is distinct from (c.user_id,c.checkout_session_id,c.reseller_id,c.utc_day,c.cost_units)
    or a.attempt_id is null or a.state is distinct from 'credentials_ready'
    or a.binding_hash is distinct from expected_binding
    or a.package_months is distinct from (case r.tier when 'bronze' then 1 when 'silver' then 3 when 'gold' then 6 when 'platinum' then 12 end)
    or (a.user_id,a.checkout_session_id,a.payment_intent_id,a.reseller_id,a.package_id,a.connections)
       is distinct from (c.user_id,c.checkout_session_id,c.payment_intent_id,c.reseller_id,c.package_id,r.connections)
    or a.expected_credits*1000000 is distinct from c.cost_units::numeric
    or a.created_at<c.reserved_at or a.provider_line_id is null or a.provider_expires_at<=clock_timestamp()
    or f.attempt_id is null or (f.user_id,f.checkout_session_id) is distinct from (c.user_id,c.checkout_session_id)
    or f.credit_cost_units is distinct from c.cost_units::numeric
    or f.balance_before_units is distinct from coalesce((select h.balance_units
      from ks_recovery_review_private.ks_saved_reservation_handoffs h where h.claim_id=c.claim_id and h.attempt_id=a.attempt_id),c.balance_units)::numeric
    or f.approved_at<c.reserved_at
    or not exists(select 1 from public.ks_preview_streaming_logins l
      where l.attempt_id=a.attempt_id and l.user_id=c.user_id and l.checkout_session_id=c.checkout_session_id)
    or not exists(select 1 from public.ks_preview_paid_orders p
      where p.checkout_session_id=c.checkout_session_id and p.fulfillment_status='setup_complete')
    or not exists(select 1 from public.iptv_customers customer
      where customer.id=f.crm_customer_id and customer.source='roomba_preview_paid'
      and customer.external_id=a.provider_line_id::bigint and customer.connections_allowed=a.connections
      and customer.expiration_at=a.provider_expires_at and customer.trial=false)
    or (exists(select 1 from ks_recovery_review_private.saved_order_review_authorizations scope where scope.policy_id=c.policy_id)
      and not exists(select 1 from ks_recovery_review_private.ks_saved_reservation_handoffs h
        join ks_recovery_review_private.ks_saved_execution_approvals p using(approval_id)
        where h.claim_id=c.claim_id and h.attempt_id=a.attempt_id and h.user_id=c.user_id and h.reseller_id=c.reseller_id
        and h.cost_units=c.cost_units and h.utc_day=c.utc_day
        and f.approver_id=p.approver_id and f.approval_hash=p.approval_hash))
    or (not exists(select 1 from public.ks_setup_review_reseller_slots s where s.claim_id=c.claim_id and s.reseller_id=c.reseller_id)
      and not exists(select 1 from ks_recovery_review_private.ks_saved_reservation_handoffs h where h.claim_id=c.claim_id
        and h.attempt_id=a.attempt_id and h.user_id=c.user_id and h.reseller_id=c.reseller_id
        and h.cost_units=c.cost_units and h.utc_day=c.utc_day))
    then raise exception 'separately_verified_preview_completion_required'; end if;
  select * into b from public.ks_setup_review_budgets where reseller_id=c.reseller_id and utc_day=c.utc_day for update;
  if not found or b.reserved_units<c.cost_units
    or (new.before_spent,new.before_reserved,new.after_spent,new.after_reserved)
       is distinct from (b.spent_units,b.reserved_units,b.spent_units+c.cost_units,b.reserved_units-c.cost_units)
    then raise exception 'review_completion_budget_mismatch'; end if;
  new.completed_at:=clock_timestamp();
  return new;
end;
$function$;

create or replace function ks_recovery_review_private.ks_saved_assert_pending_handoff(cid uuid,initial boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare h ks_recovery_review_private.ks_saved_reservation_handoffs%rowtype;
p ks_recovery_review_private.ks_saved_execution_approvals%rowtype;
a public.ks_preview_provisioning_attempts%rowtype;c public.ks_setup_review_claims%rowtype;
b public.ks_setup_review_budgets%rowtype;pol public.ks_setup_review_policies%rowtype;
s public.ks_setup_review_completions%rowtype;
begin
 select * into h from ks_recovery_review_private.ks_saved_reservation_handoffs where claim_id=cid;
 if not found then return;end if;
 select * into strict p from ks_recovery_review_private.ks_saved_execution_approvals where approval_id=h.approval_id;
 select * into strict a from public.ks_preview_provisioning_attempts where attempt_id=h.attempt_id;
 select * into strict c from public.ks_setup_review_claims where claim_id=h.claim_id;
 select * into strict b from public.ks_setup_review_budgets where reseller_id=h.reseller_id and utc_day=h.utc_day;
 select * into strict pol from public.ks_setup_review_policies where policy_id=c.policy_id;
 if initial and (p.expires_at<=clock_timestamp() or p.evidence_at<clock_timestamp()-interval '30 seconds'
 or pol.revoked_at is not null or pol.expires_at<=clock_timestamp() or h.utc_day is distinct from (clock_timestamp() at time zone 'UTC')::date)
 then raise exception 'saved_handoff_commit_expired';end if;
 if a.state='credentials_ready' then
   select * into s from public.ks_setup_review_completions where claim_id=h.claim_id;
   if not found or (s.attempt_id,s.user_id,s.checkout_session_id,s.reseller_id,s.utc_day,s.cost_units)
     is distinct from (h.attempt_id,h.user_id,c.checkout_session_id,h.reseller_id,h.utc_day,h.cost_units)
   or (s.before_spent,s.before_reserved,s.after_spent,s.after_reserved)
     is distinct from (h.before_spent,h.before_reserved,h.before_spent+h.cost_units,h.before_reserved-h.cost_units)
   or b.spent_units<s.after_spent
   or exists(select 1 from public.ks_preview_reseller_dispatches where attempt_id=h.attempt_id)
   or exists(select 1 from public.ks_setup_review_reseller_slots where claim_id=h.claim_id)
   or not exists(select 1 from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id and fulfillment_status='setup_complete')
   or not exists(select 1 from public.ks_preview_paid_orders where checkout_session_id=c.checkout_session_id and fulfillment_status='setup_complete')
   or not exists(select 1 from public.ks_preview_streaming_logins l where l.attempt_id=a.attempt_id and l.user_id=c.user_id and l.checkout_session_id=c.checkout_session_id)
   or not exists(select 1 from public.ks_preview_paid_fulfillments f join public.iptv_customers crm on crm.id=f.crm_customer_id
     where f.attempt_id=h.attempt_id and f.user_id=h.user_id and f.checkout_session_id=c.checkout_session_id
     and f.credit_cost_units=h.cost_units and f.balance_before_units=h.balance_units and f.approval_hash=p.approval_hash and f.approver_id=p.approver_id
     and crm.source='roomba_preview_paid' and crm.external_id=a.provider_line_id::bigint and crm.expiration_at=a.provider_expires_at
     and crm.connections_allowed=a.connections and crm.trial=false and crm.iptv_password is null
     and encode(extensions.digest(crm.username,'sha256'),'hex')=a.username_hash)
   then raise exception 'saved_handoff_settlement_incomplete';end if;
   return;
 end if;
 if a.state not in ('dispatching','provider_verified','reconciliation_required')
 or (h.before_reserved,h.before_spent) is distinct from (b.reserved_units,b.spent_units)
 or exists(select 1 from public.ks_setup_review_reseller_slots where claim_id=h.claim_id)
 or not exists(select 1 from public.ks_preview_reseller_dispatches d where d.attempt_id=h.attempt_id
 and (d.reseller_id,d.approver_id,d.approval_hash,d.approval_expires_at,d.credit_cost_units,d.balance_units)
 is not distinct from (h.reseller_id,p.approver_id,p.approval_hash,p.expires_at,h.cost_units::numeric,h.balance_units::numeric))
 or exists(select 1 from public.ks_preview_paid_fulfillments where attempt_id=h.attempt_id)
 then raise exception 'saved_handoff_transaction_incomplete';end if;
end;$$;
create or replace function ks_recovery_review_private.ks_saved_pending_check() returns trigger
language plpgsql security invoker set search_path='' as $$
declare row_data jsonb;cid uuid;
begin
 row_data:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 for cid in select h.claim_id from ks_recovery_review_private.ks_saved_reservation_handoffs h
 where h.claim_id::text=row_data->>'claim_id' or h.attempt_id::text=row_data->>'attempt_id'
 or (row_data ? 'checkout_session_id' and exists(select 1 from public.ks_setup_review_claims c where c.claim_id=h.claim_id and c.checkout_session_id=row_data->>'checkout_session_id'))
 or (tg_table_name='ks_setup_review_budgets' and h.reseller_id=row_data->>'reseller_id' and h.utc_day::text=row_data->>'utc_day')
 loop perform ks_recovery_review_private.ks_saved_assert_pending_handoff(cid,tg_table_name='ks_saved_reservation_handoffs');end loop;
 return null;
end;$$;

create constraint trigger ks_saved_settlement_0 after insert or update or delete on public.ks_setup_review_completions deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_settlement_1 after insert or update or delete on public.ks_preview_streaming_logins deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_settlement_2 after insert or update or delete on public.ks_setup_order_queue deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_settlement_3 after insert or update or delete on public.ks_preview_paid_orders deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
-- Completion only. Never calls provider transport. Fresh independently verified
-- provider proof and exact credit delta must be established by trusted server.
create function ks_recovery_review_private.complete_saved_order(
 p_claim uuid,p_attempt uuid,p_token uuid,p_owner uuid,p_username text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ks_setup_review_claims%rowtype;
begin
 perform ks_recovery_review_private.ks_saved_lock_order(p_claim,p_attempt);
 select * into strict c from public.ks_setup_review_claims where claim_id=p_claim;
 if c.user_id is distinct from p_owner or not exists(
 select 1 from ks_recovery_review_private.ks_saved_reservation_handoffs h
 where h.claim_id=p_claim and h.attempt_id=p_attempt and h.user_id=p_owner)
 then raise exception 'saved_completion_handoff_required';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||c.reseller_id,0))
 then raise exception 'reseller_reservation_busy';end if;
 return public.ks_complete_reviewed_preview_setup(p_claim,p_attempt,p_token,p_owner,p_username);
end;$$;
revoke all on function ks_recovery_review_private.complete_saved_order(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

commit;
