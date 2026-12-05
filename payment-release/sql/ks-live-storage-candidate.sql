-- CANDIDATE ONLY: not an installed migration. All new storage is locked to the owner.
-- The existing six-way reseller exclusion is extended, not replaced with a separate lock.
create table public.ks_live_provisioning_attempts (
 attempt_id uuid primary key,
 checkout_session_id text not null unique references public.ks_payment_receipts(checkout_session_id) on delete restrict check(checkout_session_id ~ '^cs_live_[A-Za-z0-9]+$'),
 user_id uuid not null unique references auth.users(id) on delete restrict,
 payment_intent_id text not null unique check(payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
 binding_hash text not null check(binding_hash ~ '^[a-f0-9]{64}$'),
 claim_token uuid not null unique default gen_random_uuid(),
 reseller_id text not null check(reseller_id ~ '^[1-9][0-9]{0,14}$'),
 package_id text not null check(package_id ~ '^[1-9][0-9]{0,14}$'),
 package_months integer not null check(package_months in (1,3,6,12)),
 connections integer not null check(connections between 1 and 5),
 credit_cost_units bigint not null check(credit_cost_units between 1 and 1000000000000),
 bouquet_ids integer[] not null check(cardinality(bouquet_ids) between 1 and 2000),
 login_envelope jsonb not null check(jsonb_typeof(login_envelope)='object'),
 username_hash text not null unique check(username_hash ~ '^[a-f0-9]{64}$'),
 state text not null default 'reserved' check(state in ('reserved','dispatching','provider_verified','reconciliation_required','credentials_ready')),
 provider_line_id text unique check(provider_line_id ~ '^[1-9][0-9]{0,14}$'),
 provider_expires_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check((state in ('provider_verified','credentials_ready') and provider_line_id is not null and provider_expires_at is not null)
 or (state in ('reserved','dispatching','reconciliation_required') and provider_line_id is null and provider_expires_at is null))
);
create table public.ks_live_reseller_dispatches (
 reseller_id text primary key,
 attempt_id uuid not null unique references public.ks_live_provisioning_attempts(attempt_id) on delete restrict,
 approver_id uuid not null references auth.users(id) on delete restrict,
 approval_hash text not null unique check(approval_hash ~ '^[a-f0-9]{64}$'),
 approval_expires_at timestamptz not null,
 credit_cost_units bigint not null check(credit_cost_units between 1 and 1000000000000),
 balance_units bigint not null check(balance_units between credit_cost_units and 1000000000000),
 claimed_at timestamptz not null default clock_timestamp()
);
-- Completion/credential handoff deliberately absent until atomic CRM completion is designed.
alter table public.ks_live_provisioning_attempts enable row level security;
alter table public.ks_live_reseller_dispatches enable row level security;
revoke all on public.ks_live_provisioning_attempts,public.ks_live_reseller_dispatches from public,anon,authenticated,service_role;
create function public.ks_guard_live_provisioning_attempt() returns trigger
language plpgsql security invoker set search_path='' as $$
declare r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype; route jsonb;
begin
 if tg_op='DELETE' then raise exception 'live_attempt_history_immutable'; end if;
 if tg_op='INSERT' then
  if new.state<>'reserved' or new.provider_line_id is not null or new.provider_expires_at is not null then raise exception 'reserved_live_attempt_required'; end if;
  if (select array_agg(k order by k) from jsonb_object_keys(new.login_envelope) k) is distinct from array['ciphertext','iv','keyId','tag','version']::text[]
   or new.login_envelope->>'version' is distinct from '1'
   or coalesce(new.login_envelope->>'keyId','') !~ '^[A-Za-z0-9_-]{1,32}$'
   or coalesce(new.login_envelope->>'iv','') !~ '^[A-Za-z0-9+/]{16}$'
   or coalesce(new.login_envelope->>'tag','') !~ '^[A-Za-z0-9+/]{22}==$'
   or coalesce(new.login_envelope->>'ciphertext','') !~ '^[A-Za-z0-9+/]+={0,2}$'
   or length(new.login_envelope->>'ciphertext') not between 32 and 2048
   or exists(select 1 from unnest(new.bouquet_ids) b where b is null or b<=0)
   or cardinality(new.bouquet_ids)<>(select count(distinct b) from unnest(new.bouquet_ids) b)
   then raise exception 'invalid_live_attempt_binding'; end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=new.checkout_session_id for update;
  if not found or r.livemode is distinct from true or r.activated is distinct from false or r.expires_at is not null
   or r.user_id is distinct from new.user_id or r.payment_intent_id is distinct from new.payment_intent_id
   or r.connections is distinct from new.connections or r.currency is distinct from 'usd'
   or new.package_months is distinct from (case r.tier when 'bronze' then 1 when 'silver' then 3 when 'gold' then 6 when 'platinum' then 12 end)
   then raise exception 'verified_live_receipt_required'; end if;
  select * into q from public.ks_setup_order_queue where checkout_session_id=new.checkout_session_id;
  if not found or q.fulfillment_status is distinct from 'awaiting_activation'
   or (q.payment_intent_id,q.user_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
    is distinct from (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
   then raise exception 'live_queue_mismatch'; end if;
  route:=public.ks_paid_order_route_candidate(new.checkout_session_id);
  if route->>'destination' is distinct from 'new_service_review' or route->>'reason' is distinct from 'new_service_requested'
   or route->>'request_kind' is distinct from 'new_service' or route->>'user_id' is distinct from new.user_id::text
   or route->>'payment_intent_id' is distinct from new.payment_intent_id or route->>'livemode' is distinct from 'true'
   then raise exception 'live_order_requires_review'; end if;
  if public.ks_assert_preview_new_customer(new.user_id) is distinct from true then raise exception 'existing_service_requires_review'; end if;
 else
  if (to_jsonb(new)-array['state','provider_line_id','provider_expires_at','updated_at']) is distinct from (to_jsonb(old)-array['state','provider_line_id','provider_expires_at','updated_at']) then raise exception 'immutable_live_attempt_binding'; end if;
  if not ((old.state='reserved' and new.state='dispatching') or (old.state='dispatching' and new.state in ('provider_verified','reconciliation_required'))) then raise exception 'invalid_live_attempt_transition'; end if;
  if not exists(select 1 from public.ks_live_reseller_dispatches d where d.attempt_id=old.attempt_id and d.reseller_id=old.reseller_id) then raise exception 'live_dispatch_claim_required'; end if;
  if new.state='provider_verified' and (new.provider_expires_at < clock_timestamp()+make_interval(days=>27*new.package_months) or new.provider_expires_at > clock_timestamp()+make_interval(days=>32*new.package_months)) then raise exception 'provider_expiry_requires_review'; end if;
 end if;
 new.updated_at:=clock_timestamp();return new;
end; $$;
create trigger ks_guard_live_attempt before insert or update or delete on public.ks_live_provisioning_attempts for each row execute function public.ks_guard_live_provisioning_attempt();
create function public.ks_guard_live_dispatch() returns trigger language plpgsql security invoker set search_path='' as $$
declare a public.ks_live_provisioning_attempts%rowtype;
begin
 if tg_op<>'INSERT' then raise exception 'live_dispatch_remains_locked_until_atomic_completion'; end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=new.attempt_id for update;
 if not found or a.state<>'reserved' or a.reseller_id is distinct from new.reseller_id or a.credit_cost_units is distinct from new.credit_cost_units
 or new.approval_expires_at<=clock_timestamp() or new.approval_expires_at>clock_timestamp()+interval '2 minutes'
 or new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '2 minutes' then raise exception 'bounded_live_approval_required'; end if;
 return new;
end; $$;
create trigger ks_guard_live_dispatch before insert or update or delete on public.ks_live_reseller_dispatches for each row execute function public.ks_guard_live_dispatch();
create or replace function public.ks_guard_reseller_reservation_exclusion() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_table_schema<>'public' or tg_table_name not in ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots','ks_live_reseller_dispatches') then raise exception 'unsupported_reseller_reservation_table'; end if;
 if tg_op<>'INSERT' then raise exception 'reseller_reservation_is_immutable'; end if;
 if new.reseller_id is null or new.reseller_id !~ '^[1-9][0-9]{0,14}$' then raise exception 'canonical_reseller_reservation_required'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'reseller_reservation_requires_read_committed'; end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0)) then raise exception 'reseller_reservation_busy'; end if;
 if (tg_table_name<>'ks_preview_reseller_dispatches' and exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_setup_review_reseller_slots' and exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_crm_renewal_reseller_slots' and exists(select 1 from public.ks_crm_renewal_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_crm_live_renewal_reseller_slots' and exists(select 1 from public.ks_crm_live_renewal_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_crm_order_renewal_reseller_slots' and exists(select 1 from public.ks_crm_order_renewal_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_paid_renewal_send_reseller_slots' and exists(select 1 from public.ks_paid_renewal_send_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_live_reseller_dispatches' and exists(select 1 from public.ks_live_reseller_dispatches where reseller_id=new.reseller_id)) then raise exception 'reseller_reserved_for_other_work'; end if;
 return new;
end; $$;
create trigger ks_reseller_reservation_exclusion before insert or update on public.ks_live_reseller_dispatches for each row execute function public.ks_guard_reseller_reservation_exclusion();
revoke all on function public.ks_guard_live_provisioning_attempt(),public.ks_guard_live_dispatch() from public,anon,authenticated,service_role;
-- Existing service-only reservation guard needs SELECT on new table to preserve older read checks.
grant select(reseller_id) on public.ks_live_reseller_dispatches to service_role;
