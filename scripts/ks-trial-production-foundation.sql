-- Additive, locked foundation. No live trial dispatch, email or CRM integration.
-- Reviewed separately before admitting a pilot. Existing paid/CRM objects are untouched.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
create role ks_trial_execution_worker nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
create schema ks_trial_execution_private;
create schema ks_trial_execution_gateway;
revoke all on schema ks_trial_execution_private,ks_trial_execution_gateway from public,anon,authenticated,service_role,ks_trial_execution_worker;
grant usage on schema ks_trial_execution_gateway to ks_trial_execution_worker;
create table ks_trial_execution_private.control(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 email_enabled boolean not null default false,
 guard_revision text,
 pilot_owner uuid,
 pilot_until timestamptz,
 actor uuid,
 reseller_id text check(reseller_id ~ '^[1-9][0-9]{0,14}$'),
 daily_limit integer not null default 1 check(daily_limit=1),
 constraint ks_trial_foundation_locked check(not enabled and not email_enabled and guard_revision is null and pilot_owner is null and pilot_until is null and actor is null and reseller_id is null)
);
insert into ks_trial_execution_private.control(singleton) values(true);
create table ks_trial_execution_private.attempts(
 attempt_id uuid primary key,owner_id uuid not null unique,email_hash text not null unique check(email_hash ~ '^[a-f0-9]{64}$'),confirmed_at timestamptz not null,
 username_hash text not null unique check(username_hash ~ '^[a-f0-9]{64}$'),reseller_id text not null check(reseller_id ~ '^[1-9][0-9]{0,14}$'),bouquet_ids integer[] not null check(cardinality(bouquet_ids) between 1 and 2000),balance_before bigint not null check(balance_before between 0 and 1000000000000),
 login_envelope jsonb not null check(jsonb_typeof(login_envelope)='object' and login_envelope->>'v'='1' and login_envelope->>'iv' ~ '^[A-Za-z0-9_-]{16}$' and login_envelope->>'tag' ~ '^[A-Za-z0-9_-]{22}$' and login_envelope ?& array['v','iv','tag','ciphertext'] and jsonb_typeof(login_envelope->'iv')='string' and jsonb_typeof(login_envelope->'tag')='string' and jsonb_typeof(login_envelope->'ciphertext')='string' and length(login_envelope->>'ciphertext') between 1 and 512 and login_envelope->>'ciphertext' ~ '^[A-Za-z0-9_-]+$' and login_envelope - array['v','iv','tag','ciphertext']='{}'::jsonb),
 dispatch_at timestamptz not null,state text not null default 'dispatching' check(state in ('dispatching','reconciliation_required','provider_verified','credentials_ready')),
 line_id text unique check(line_id ~ '^[1-9][0-9]{0,14}$'),expires_at timestamptz,crm_id uuid unique,created_at timestamptz not null default clock_timestamp(),
 check((state in ('dispatching','reconciliation_required') and line_id is null and expires_at is null and crm_id is null) or (state='provider_verified' and line_id is not null and expires_at is not null and crm_id is null) or (state='credentials_ready' and line_id is not null and expires_at is not null and crm_id is not null))
);
create table public.ks_trial_self_service_reseller_slots(reseller_id text primary key check(reseller_id~'^[1-9][0-9]{0,14}$'),attempt_id uuid not null unique references ks_trial_execution_private.attempts(attempt_id) on delete restrict);
create table ks_trial_execution_private.outbox(
 attempt_id uuid primary key references ks_trial_execution_private.attempts(attempt_id) on delete restrict,
 owner_id uuid not null, recipient text not null check(length(recipient) between 3 and 254),
 expires_at timestamptz not null, created_at timestamptz not null default clock_timestamp(),
 first_attempt_at timestamptz, sent_at timestamptz, provider_message_id uuid unique,
 check((sent_at is null and provider_message_id is null) or
       (sent_at is not null and first_attempt_at is not null and sent_at>=first_attempt_at and provider_message_id is not null))
);

alter table ks_trial_execution_private.control enable row level security;
alter table ks_trial_execution_private.attempts enable row level security;
alter table ks_trial_execution_private.outbox enable row level security;
alter table public.ks_trial_self_service_reseller_slots enable row level security;
revoke all on all tables in schema ks_trial_execution_private from public,anon,authenticated,service_role,ks_trial_execution_worker;
revoke all on public.ks_trial_self_service_reseller_slots from public,anon,authenticated,service_role,ks_trial_execution_worker;
-- Expose readiness only, never data or write capability, to the future dedicated worker.
create function ks_trial_execution_gateway.readiness() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c ks_trial_execution_private.control%rowtype;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 select * into c from ks_trial_execution_private.control where singleton;
 return jsonb_build_object('state','foundation_locked','activationEnabled',false,'emailEnabled',false,'guardInstalled',false,'controlPresent',found);
end$$;
revoke all on function ks_trial_execution_gateway.readiness() from public,anon,authenticated,service_role;
grant execute on function ks_trial_execution_gateway.readiness() to ks_trial_execution_worker;
commit;
