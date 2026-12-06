-- ISOLATED POSTGRESQL REHEARSAL ONLY. Not a migration. Do not install in production.
-- One policy row serializes decisions for a reseller. No Stripe/provider calls,
-- no approval tokens, no worker grants, no dispatch permission.
create schema ks_auto_budget_fixture;
revoke all on schema ks_auto_budget_fixture from public;

create table ks_auto_budget_fixture.policy (
 reseller text primary key,
 enabled boolean not null default false,
 max_order bigint not null check (max_order between 1 and 1000000000000),
 max_daily bigint not null check (max_daily between 1 and 1000000000000),
 minimum_reserve bigint not null check (minimum_reserve between 0 and 1000000000000),
 max_daily_orders integer not null check (max_daily_orders between 1 and 1000000)
);

create table ks_auto_budget_fixture.reservation (
 attempt uuid primary key,
 checkout_session text not null unique check (checkout_session ~ '^cs_live_[A-Za-z0-9]+$'),
 payment_intent text not null unique check (payment_intent ~ '^pi_[A-Za-z0-9]+$'),
 owner_id uuid not null,
 reseller text not null references ks_auto_budget_fixture.policy(reseller),
 review_digest text not null check (review_digest ~ '^[a-f0-9]{64}$'),
 cost bigint not null check (cost between 1 and 1000000000000),
 reserved_at timestamptz not null,
 state text not null default 'reserved' check (state in ('reserved','dispatching','uncertain','settled')),
 settled_at timestamptz,
 check ((state='settled') = (settled_at is not null)),
 check (settled_at is null or settled_at>=reserved_at)
);

-- Inputs are fixture snapshots, NOT client authorization. Integration must
-- obtain identity and settled payment from trusted server/database sources,
-- bind to the existing attempt and receipt, and include existing manual spend.
create function ks_auto_budget_fixture.reserve(
 p_attempt uuid,p_session text,p_intent text,p_owner uuid,p_reseller text,
 p_digest text,p_cost bigint,p_balance bigint,p_fixture_eligible boolean
) returns text language plpgsql security invoker set search_path='' as $$
declare
 cfg ks_auto_budget_fixture.policy%rowtype;
 t timestamptz;
 day_start timestamptz;
 used_units numeric;
 used_orders bigint;
 outstanding_units numeric;
begin
 -- READ COMMITTED is required by this rehearsal: subsequent statements must
 -- see committed reservations after waiting for the shared policy row lock.
 if current_setting('transaction_isolation') <> 'read committed' then return 'isolation_not_supported'; end if;
 if p_fixture_eligible is distinct from true or p_attempt is null or p_owner is null
 or p_reseller is null or p_session is null or p_session !~ '^cs_live_[A-Za-z0-9]+$'
 or length(p_session)>200 or p_intent is null or p_intent !~ '^pi_[A-Za-z0-9]+$'
 or length(p_intent)>200 or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
 or p_cost is null or p_cost<1 or p_cost>1000000000000
 or p_balance is null or p_balance<0 or p_balance>1000000000000 then return 'invalid_review'; end if;
 select * into cfg from ks_auto_budget_fixture.policy where reseller=p_reseller for update;
 if not found or cfg.enabled is distinct from true then return 'policy_locked';end if;
 if exists(select 1 from ks_auto_budget_fixture.reservation
 where attempt=p_attempt or checkout_session=p_session or payment_intent=p_intent) then return 'duplicate_requires_review';end if;
 if p_cost>cfg.max_order then return 'order_limit';end if;
 t:=clock_timestamp();
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 -- Outstanding/uncertain attempts carry over midnight. Settled reservations
 -- count on both their reservation and settlement dates, conservatively.
 select coalesce(sum(cost),0),count(*),
 coalesce(sum(cost) filter(where state<>'settled'),0)
 into used_units,used_orders,outstanding_units
 from ks_auto_budget_fixture.reservation where reseller=p_reseller
 and (state<>'settled' or reserved_at>=day_start or settled_at>=day_start);
 if used_units+p_cost>cfg.max_daily or used_orders>=cfg.max_daily_orders then return 'daily_limit';end if;
 if p_balance::numeric-outstanding_units-p_cost<cfg.minimum_reserve then return 'reserve_limit';end if;
 begin
 insert into ks_auto_budget_fixture.reservation(attempt,checkout_session,payment_intent,owner_id,reseller,review_digest,cost,reserved_at)
 values(p_attempt,p_session,p_intent,p_owner,p_reseller,p_digest,p_cost,t);
 exception when unique_violation then return 'duplicate_requires_review';
 end;
 return 'reserved_no_dispatch';
end $$;
revoke all on all tables in schema ks_auto_budget_fixture from public;
revoke all on all functions in schema ks_auto_budget_fixture from public;
