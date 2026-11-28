-- DRAFT ONLY; no real dispatch path, no grants. Pending handoff only.
begin;
create table ks_recovery_review_private.ks_saved_execution_approvals (
 approval_id uuid primary key, claim_id uuid not null references public.ks_setup_review_claims(claim_id),
 attempt_id uuid not null references public.ks_preview_provisioning_attempts(attempt_id),
 user_id uuid not null, approver_id uuid not null references public.profiles(id),
 operation text not null check(operation='new_line'), environment text not null check(environment='preview'),
 checkout_session_id text not null, payment_intent_id text not null, reseller_id text not null,
 package_id text not null, package_fingerprint text not null, binding_hash text not null,
 package_months integer not null, connections integer not null, bouquets integer[] not null,
 cost_units bigint not null check(cost_units between 1 and 1000000000000),
 balance_units bigint not null check(balance_units between 1 and 1000000000000),
 evidence_at timestamptz not null, expires_at timestamptz not null,
 approval_hash text not null unique check(approval_hash ~ '^[a-f0-9]{64}$')
);
create table ks_recovery_review_private.ks_saved_reservation_handoffs (
 claim_id uuid primary key references public.ks_setup_review_claims(claim_id),
 attempt_id uuid not null unique references public.ks_preview_provisioning_attempts(attempt_id),
 approval_id uuid not null unique references ks_recovery_review_private.ks_saved_execution_approvals(approval_id),
 user_id uuid not null, reseller_id text not null, utc_day date not null,
 cost_units bigint not null, balance_units bigint not null,
 before_reserved bigint not null, before_spent bigint not null,
 handed_off_at timestamptz not null default clock_timestamp()
);
alter table ks_recovery_review_private.ks_saved_execution_approvals enable row level security;
alter table ks_recovery_review_private.ks_saved_reservation_handoffs enable row level security;
revoke all on ks_recovery_review_private.ks_saved_execution_approvals,ks_recovery_review_private.ks_saved_reservation_handoffs from public,anon,authenticated,service_role;
-- No grants. The connected role design is outstanding.

create function ks_recovery_review_private.ks_saved_lock_order(p_claim uuid,p_attempt uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare c public.ks_setup_review_claims%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'saved_read_committed_required'; end if;
 select * into strict c from public.ks_setup_review_claims where claim_id=p_claim;
 perform 1 from public.profiles where id=c.user_id for update;
 perform 1 from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id for update;
 perform 1 from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id for update;
 perform 1 from public.ks_setup_review_claims where claim_id=p_claim for update;
 perform 1 from public.ks_preview_provisioning_attempts where attempt_id=p_attempt for update;
 perform 1 from public.ks_setup_review_policies where policy_id=c.policy_id for share;
end; $$;

create function ks_recovery_review_private.ks_saved_canonical_binding(p_claim uuid) returns text
language sql stable security invoker set search_path='' as $$
 select encode(extensions.digest(
  '{"sessionId":'||to_json(r.checkout_session_id)::text||',"ownerId":'||to_json(c.user_id::text)::text
  ||',"intentId":'||to_json(c.payment_intent_id)::text||',"tier":'||to_json(r.tier)::text
  ||',"connections":'||r.connections::text||',"amountCents":'||r.amount_cents::text
  ||',"resellerId":'||to_json(c.reseller_id)::text||',"packageFingerprint":'||to_json(c.package_fingerprint)::text||'}','sha256'),'hex')
 from public.ks_setup_review_claims c join public.ks_payment_receipts r using(checkout_session_id) where c.claim_id=p_claim
$$;

create function ks_recovery_review_private.ks_saved_validate_approval(p ks_recovery_review_private.ks_saved_execution_approvals) returns void
language plpgsql volatile security invoker set search_path='' as $$
declare c public.ks_setup_review_claims%rowtype; a public.ks_preview_provisioning_attempts%rowtype;
 r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype; pol public.ks_setup_review_policies%rowtype;
 scope ks_recovery_review_private.saved_order_review_authorizations%rowtype;
begin
 select * into strict c from public.ks_setup_review_claims where claim_id=p.claim_id;
 select * into strict a from public.ks_preview_provisioning_attempts where attempt_id=p.attempt_id;
 select * into strict r from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id;
 select * into strict q from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id;
 select * into strict pol from public.ks_setup_review_policies where policy_id=c.policy_id;
 select * into scope from ks_recovery_review_private.saved_order_review_authorizations where policy_id=c.policy_id for share;
 if not found or (scope.user_id,scope.approver_id,scope.checkout_session_id,scope.payment_intent_id,scope.reseller_id,scope.package_id,scope.package_fingerprint)
 is distinct from (p.user_id,p.approver_id,p.checkout_session_id,p.payment_intent_id,p.reseller_id,p.package_id,p.package_fingerprint)
 or scope.approved_at is distinct from pol.starts_at or scope.expires_at is distinct from pol.expires_at
 or scope.expires_at<=clock_timestamp() or p.expires_at>scope.expires_at
 or p.cost_units<>1000000 or p.approver_id=p.user_id
 or (r.tier,r.connections,r.duration_days,r.amount_cents,r.currency) is distinct from ('bronze'::text,1,30,2000,'usd'::text)
 or not exists(select 1 from auth.users u where u.id=p.approver_id and lower(btrim(u.email))='djudge47@gmail.com' and u.email_confirmed_at is not null and u.is_anonymous is false)
 or not exists(select 1 from auth.users u join public.profiles pr on pr.id=u.id where u.id=p.user_id and u.email_confirmed_at is not null and u.is_anonymous is false and lower(btrim(u.email))=lower(btrim(pr.email)) and pr.subscription_status='inactive' and pr.active_connections=0 and pr.subscription_expires_at is null)
 or not exists(select 1 from public.ks_paid_order_routes s join public.ks_checkout_requests k using(checkout_session_id)
 where s.checkout_session_id=p.checkout_session_id and s.user_id=p.user_id and s.payment_intent_id=p.payment_intent_id and s.livemode is false and s.request_kind='new_service' and s.destination='new_service_review' and s.reason='new_service_requested'
 and k.user_id=p.user_id and k.request_id=scope.request_id and k.return_origin=scope.return_origin and k.binding_version=1 and k.livemode is false and k.kind='new_service')
 or exists(select 1 from public.ks_crm_portal_links where user_id=p.user_id)
 then raise exception 'saved_handoff_scope_required';end if;
 if (p.user_id,p.checkout_session_id,p.payment_intent_id,p.reseller_id,p.package_id,p.package_fingerprint,p.cost_units)
  is distinct from (c.user_id,c.checkout_session_id,c.payment_intent_id,c.reseller_id,c.package_id,c.package_fingerprint,c.cost_units)
  or p.operation<>'new_line' or p.environment<>'preview' or c.environment<>'preview'
  or (a.user_id,a.checkout_session_id,a.payment_intent_id,a.reseller_id,a.package_id,a.connections)
   is distinct from (c.user_id,c.checkout_session_id,c.payment_intent_id,c.reseller_id,c.package_id,r.connections)
  or a.state<>'reserved' or a.created_at<c.reserved_at
  or a.binding_hash is distinct from ks_recovery_review_private.ks_saved_canonical_binding(c.claim_id)
  or p.binding_hash is distinct from a.binding_hash
  or p.package_months is distinct from a.package_months or p.connections is distinct from a.connections
  or p.bouquets is distinct from a.bouquet_ids or a.expected_credits*1000000<>p.cost_units
  or r.livemode or r.activated or r.expires_at is not null
  or q.fulfillment_status<>'awaiting_activation'
  or not exists(select 1 from public.ks_setup_purchase_intents i where i.checkout_session_id=c.checkout_session_id
   and i.user_id=c.user_id and i.kind='new_service' and i.new_service_attested and i.source='authenticated_checkout')
 then raise exception 'saved_approval_binding_required'; end if;
 if pol.revoked_at is not null or pol.starts_at>clock_timestamp() or pol.expires_at<=clock_timestamp()
  or pol.mode<>'review-only' or (pol.policy_hash,pol.reseller_id,pol.environment) is distinct from (c.policy_hash,c.reseller_id,c.environment)
  or c.utc_day<>(clock_timestamp() at time zone 'UTC')::date
  or not exists(select 1 from public.ks_setup_review_packages k where k.policy_id=c.policy_id and k.tier=r.tier
   and k.connections=r.connections and k.package_id=c.package_id and k.package_fingerprint=c.package_fingerprint
   and k.max_cost_units>=c.cost_units) or pol.per_order_units<c.cost_units
 then raise exception 'saved_current_policy_required'; end if;
 if p.evidence_at>clock_timestamp() or p.evidence_at<clock_timestamp()-interval '30 seconds'
  or p.expires_at<=clock_timestamp() or p.expires_at>clock_timestamp()+interval '2 minutes'
  or p.balance_units<p.cost_units
 then raise exception 'saved_fresh_approval_required'; end if;
 if not exists(select 1 from public.ks_setup_review_reseller_slots where claim_id=c.claim_id and reseller_id=c.reseller_id)
  or exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=c.reseller_id)
  or exists(select 1 from public.ks_preview_provisioning_attempts x where x.reseller_id=c.reseller_id
    and x.attempt_id<>a.attempt_id and x.state in ('reserved','dispatching','provider_verified','reconciliation_required'))
 then raise exception 'saved_exclusive_source_required'; end if;
 perform public.ks_assert_preview_new_customer(c.user_id);
end; $$;

create function ks_recovery_review_private.ks_saved_guard_approval() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op<>'INSERT' then raise exception 'saved_evidence_is_immutable'; end if;
 perform ks_recovery_review_private.ks_saved_lock_order(new.claim_id,new.attempt_id);
 perform ks_recovery_review_private.ks_saved_validate_approval(new);
 return new;
end; $$;
create trigger ks_saved_guard_approval before insert or update or delete on ks_recovery_review_private.ks_saved_execution_approvals
 for each row execute function ks_recovery_review_private.ks_saved_guard_approval();

create function ks_recovery_review_private.ks_saved_guard_handoff() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p ks_recovery_review_private.ks_saved_execution_approvals%rowtype; c public.ks_setup_review_claims%rowtype;
 b public.ks_setup_review_budgets%rowtype; pol public.ks_setup_review_policies%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'saved_evidence_is_immutable'; end if;
 select * into strict p from ks_recovery_review_private.ks_saved_execution_approvals where approval_id=new.approval_id;
 if (new.claim_id,new.attempt_id,new.user_id,new.reseller_id,new.cost_units,new.balance_units)
  is distinct from (p.claim_id,p.attempt_id,p.user_id,p.reseller_id,p.cost_units,p.balance_units)
 then raise exception 'saved_handoff_binding_required'; end if;
 perform ks_recovery_review_private.ks_saved_lock_order(new.claim_id,new.attempt_id);
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0))
 then raise exception 'reseller_reservation_busy'; end if;
 perform ks_recovery_review_private.ks_saved_validate_approval(p);
 select * into strict c from public.ks_setup_review_claims where claim_id=new.claim_id;
 perform 1 from public.ks_setup_review_reseller_slots where claim_id=c.claim_id for update;
 select * into strict b from public.ks_setup_review_budgets where reseller_id=c.reseller_id and utc_day=c.utc_day for update;
 select * into strict pol from public.ks_setup_review_policies where policy_id=c.policy_id;
 if new.utc_day<>c.utc_day or (new.before_reserved,new.before_spent) is distinct from (b.reserved_units,b.spent_units)
  or b.reserved_units<c.cost_units or b.spent_units+b.reserved_units>least(b.daily_limit_units,pol.daily_limit_units)
  or p.balance_units<b.reserved_units+pol.min_reserve_units
 then raise exception 'saved_reserved_budget_required'; end if;
 new.handed_off_at:=clock_timestamp();
 return new;
end; $$;
create trigger ks_saved_guard_handoff before insert or update or delete on ks_recovery_review_private.ks_saved_reservation_handoffs
 for each row execute function ks_recovery_review_private.ks_saved_guard_handoff();

-- The caller is a simulated trusted service. This records fictional approval
-- evidence; it does not authenticate an administrator or enable any send path.
create function ks_recovery_review_private.ks_saved_capture_approval(p_id uuid,p_claim uuid,p_attempt uuid,p_approver uuid,
 p_hash text,p_balance bigint,p_evidence timestamptz,p_expiry timestamptz,p_operation text default 'new_line')
returns uuid language plpgsql security invoker set search_path='' as $$
begin
 insert into ks_recovery_review_private.ks_saved_execution_approvals
 select p_id,c.claim_id,a.attempt_id,c.user_id,p_approver,p_operation,'preview',c.checkout_session_id,
  c.payment_intent_id,c.reseller_id,c.package_id,c.package_fingerprint,a.binding_hash,a.package_months,
  a.connections,a.bouquet_ids,c.cost_units,p_balance,p_evidence,p_expiry,p_hash
 from public.ks_setup_review_claims c join public.ks_preview_provisioning_attempts a on a.attempt_id=p_attempt
 where c.claim_id=p_claim;
 if not found then raise exception 'saved_claim_attempt_required'; end if;
 return p_id;
end; $$;

create function ks_recovery_review_private.ks_saved_transfer(p_approval uuid,p_token uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare p ks_recovery_review_private.ks_saved_execution_approvals%rowtype; h ks_recovery_review_private.ks_saved_reservation_handoffs%rowtype;
 c public.ks_setup_review_claims%rowtype; a public.ks_preview_provisioning_attempts%rowtype;
 b public.ks_setup_review_budgets%rowtype;
begin
 select * into strict p from ks_recovery_review_private.ks_saved_execution_approvals where approval_id=p_approval;
 perform ks_recovery_review_private.ks_saved_lock_order(p.claim_id,p.attempt_id);
 select * into strict a from public.ks_preview_provisioning_attempts where attempt_id=p.attempt_id;
 if a.claim_token is distinct from p_token then raise exception 'saved_attempt_token_required'; end if;
 select * into h from ks_recovery_review_private.ks_saved_reservation_handoffs where claim_id=p.claim_id;
 if found then
  if (h.attempt_id,h.approval_id) is distinct from (p.attempt_id,p_approval) then raise exception 'saved_replay_binding_changed'; end if;
  return jsonb_build_object('replayed',true,'would_dispatch',false,'may_dispatch',false,'state',a.state);
 end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||p.reseller_id,0))
 then raise exception 'reseller_reservation_busy'; end if;
 perform ks_recovery_review_private.ks_saved_validate_approval(p);
 select * into strict c from public.ks_setup_review_claims where claim_id=p.claim_id;
 perform 1 from public.ks_setup_review_reseller_slots where claim_id=c.claim_id for update;
 select * into strict b from public.ks_setup_review_budgets where reseller_id=c.reseller_id and utc_day=c.utc_day for update;
 insert into ks_recovery_review_private.ks_saved_reservation_handoffs(claim_id,attempt_id,approval_id,user_id,reseller_id,utc_day,
  cost_units,balance_units,before_reserved,before_spent)
 values(c.claim_id,a.attempt_id,p.approval_id,c.user_id,c.reseller_id,c.utc_day,c.cost_units,p.balance_units,b.reserved_units,b.spent_units);
 delete from public.ks_setup_review_reseller_slots where claim_id=c.claim_id and reseller_id=c.reseller_id;
 if not public.ks_begin_approved_preview_provisioning(a.attempt_id,p_token,p.approver_id,p.approval_hash,
  p.expires_at,p.cost_units,p.balance_units) then raise exception 'saved_dispatch_not_claimed'; end if;
 return jsonb_build_object('replayed',false,'would_dispatch',true,'may_dispatch',false,'state','dispatching');
end; $$;


CREATE OR REPLACE FUNCTION public.ks_guard_setup_review_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op='DELETE' then
    if tg_table_name='ks_setup_review_reseller_slots' and exists(
      select 1 from ks_recovery_review_private.ks_saved_reservation_handoffs h
      join ks_recovery_review_private.ks_saved_execution_approvals p using(approval_id)
      join public.ks_preview_provisioning_attempts a on a.attempt_id=h.attempt_id
      where h.claim_id=old.claim_id and h.reseller_id=old.reseller_id
      and a.state='reserved' and p.expires_at>clock_timestamp()
      and p.evidence_at>=clock_timestamp()-interval '30 seconds'
    ) then return old;end if;
    if tg_table_name='ks_setup_review_reseller_slots' and exists(
      select 1 from public.ks_setup_review_completions s
      join public.ks_setup_review_budgets b on b.reseller_id=s.reseller_id and b.utc_day=s.utc_day
      join public.ks_setup_order_queue q on q.checkout_session_id=s.checkout_session_id
      where s.claim_id=old.claim_id and s.reseller_id=old.reseller_id
        and b.spent_units=s.after_spent and b.reserved_units=s.after_reserved
        and q.fulfillment_status='setup_complete') then return old; end if;
    raise exception 'setup_review_history_cannot_be_deleted';
  end if;
  if tg_table_name='ks_setup_review_policies' then
    if (to_jsonb(new)-'revoked_at') is distinct from (to_jsonb(old)-'revoked_at')
      or old.revoked_at is not null or new.revoked_at is null then raise exception 'setup_review_policy_is_immutable'; end if;
  elsif tg_table_name='ks_setup_review_budgets' then
    if (to_jsonb(new)-array['reserved_units','spent_units']) is distinct from (to_jsonb(old)-array['reserved_units','spent_units']) then
      raise exception 'setup_review_budget_cannot_be_reset';
    end if;
    if new.spent_units=old.spent_units and new.reserved_units>=old.reserved_units then return new; end if;
    if not exists(select 1 from public.ks_setup_review_completions s
      join public.ks_setup_order_queue q using(checkout_session_id)
      where s.reseller_id=old.reseller_id and s.utc_day=old.utc_day
        and (s.before_spent,s.before_reserved,s.after_spent,s.after_reserved)
          =(old.spent_units,old.reserved_units,new.spent_units,new.reserved_units)
        and q.fulfillment_status='setup_complete') then raise exception 'verified_review_settlement_required'; end if;
  else raise exception 'setup_review_binding_is_immutable';
  end if;
  return new;
end;
$function$;

-- This staging guard deliberately prevents finalization: only the handoff
-- and unresolved dispatch states are supported until completion is integrated.
create function ks_recovery_review_private.ks_saved_assert_pending_handoff(cid uuid,initial boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare h ks_recovery_review_private.ks_saved_reservation_handoffs%rowtype;
p ks_recovery_review_private.ks_saved_execution_approvals%rowtype;
a public.ks_preview_provisioning_attempts%rowtype;c public.ks_setup_review_claims%rowtype;
b public.ks_setup_review_budgets%rowtype;pol public.ks_setup_review_policies%rowtype;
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
 if a.state not in ('dispatching','provider_verified','reconciliation_required')
 or (h.before_reserved,h.before_spent) is distinct from (b.reserved_units,b.spent_units)
 or exists(select 1 from public.ks_setup_review_reseller_slots where claim_id=h.claim_id)
 or not exists(select 1 from public.ks_preview_reseller_dispatches d where d.attempt_id=h.attempt_id
 and (d.reseller_id,d.approver_id,d.approval_hash,d.approval_expires_at,d.credit_cost_units,d.balance_units)
 is not distinct from (h.reseller_id,p.approver_id,p.approval_hash,p.expires_at,h.cost_units::numeric,h.balance_units::numeric))
 or exists(select 1 from public.ks_preview_paid_fulfillments where attempt_id=h.attempt_id)
 then raise exception 'saved_handoff_transaction_incomplete';end if;
end;$$;
create function ks_recovery_review_private.ks_saved_pending_check() returns trigger
language plpgsql security invoker set search_path='' as $$
declare row_data jsonb;cid uuid;
begin
 row_data:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 for cid in select h.claim_id from ks_recovery_review_private.ks_saved_reservation_handoffs h
 where h.claim_id::text=row_data->>'claim_id' or h.attempt_id::text=row_data->>'attempt_id'
 or (tg_table_name='ks_setup_review_budgets' and h.reseller_id=row_data->>'reseller_id' and h.utc_day::text=row_data->>'utc_day')
 loop perform ks_recovery_review_private.ks_saved_assert_pending_handoff(cid,tg_table_name='ks_saved_reservation_handoffs');end loop;
 return null;
end;$$;
create constraint trigger ks_saved_handoff_commit after insert on ks_recovery_review_private.ks_saved_reservation_handoffs deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_pending_0 after insert or update or delete on public.ks_preview_provisioning_attempts deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_pending_1 after insert or update or delete on public.ks_preview_reseller_dispatches deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_pending_2 after insert or update or delete on public.ks_setup_review_reseller_slots deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_pending_3 after insert or update or delete on public.ks_setup_review_budgets deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
create constraint trigger ks_saved_pending_4 after insert or update or delete on public.ks_preview_paid_fulfillments deferrable initially deferred for each row execute function ks_recovery_review_private.ks_saved_pending_check();
revoke all on table ks_recovery_review_private.ks_saved_execution_approvals,ks_recovery_review_private.ks_saved_reservation_handoffs from public,anon,authenticated,service_role;
revoke all on function ks_recovery_review_private.ks_saved_lock_order(uuid,uuid),ks_recovery_review_private.ks_saved_canonical_binding(uuid),ks_recovery_review_private.ks_saved_validate_approval(ks_recovery_review_private.ks_saved_execution_approvals),ks_recovery_review_private.ks_saved_guard_approval(),ks_recovery_review_private.ks_saved_guard_handoff(),ks_recovery_review_private.ks_saved_capture_approval(uuid,uuid,uuid,uuid,text,bigint,timestamptz,timestamptz,text),ks_recovery_review_private.ks_saved_transfer(uuid,uuid),ks_recovery_review_private.ks_saved_assert_pending_handoff(uuid,boolean),ks_recovery_review_private.ks_saved_pending_check() from public,anon,authenticated,service_role;

commit;
