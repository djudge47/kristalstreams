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
grant usage on schema ks_auto_execution_gateway to ks_auto_order_worker;
grant execute on function ks_auto_execution_gateway.claim_next() to ks_auto_order_worker;
-- No lease expiration or automatic reclaim: a lost claim response must be reviewed.
-- Integration must reconcile claims with existing manual attempts under shared locks.
