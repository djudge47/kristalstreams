-- LOCAL FIXTURE ONLY: minimal relevant production-shaped tables, no production records.
-- Run only in a disposable local database named ks_trial_fixture.
do $$begin if current_database()<>'ks_trial_fixture' then raise exception 'fixture_database_required';end if;end$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text not null,email_confirmed_at timestamptz,is_anonymous boolean not null default false);
create table public.profiles(id uuid primary key references auth.users(id) on delete cascade,email text not null unique,full_name text,subscription_tier text default 'basic',subscription_status text default 'inactive',connections_allowed integer default 1 check(connections_allowed between 1 and 5),active_connections integer default 0 check(active_connections>=0 and active_connections<=connections_allowed),subscription_expires_at timestamptz,stripe_checkout_session_id text,stripe_payment_intent_id text,updated_at timestamptz default now());
create table public.iptv_customers(id uuid primary key default gen_random_uuid(),external_id bigint not null unique,username text not null,iptv_password text,customer_name text,email text,package_name text,account_status text not null default 'active',trial boolean not null default false,connections_allowed integer not null default 1,expiration_at timestamptz,monthly_price numeric default 0,payment_status text default 'unpaid',source text not null default 'panel_screenshot_import');
create table public.ks_crm_portal_links(customer_id uuid primary key references public.iptv_customers(id) on delete restrict,user_id uuid not null references auth.users(id) on delete restrict,email_at_link text not null,confirmed_at_link timestamptz not null,external_id bigint not null,linked_by uuid not null references auth.users(id) on delete restrict);
create table public.iptv_customer_activity(id uuid primary key default gen_random_uuid(),customer_id uuid not null references public.iptv_customers(id) on delete cascade,activity_type text not null,title text not null,details text);
create table public.ks_trial_requests(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,livemode boolean not null,customer_email text not null,full_name text,requested_at timestamptz not null default now(),expires_at timestamptz not null,activated boolean not null default false,unique(user_id,livemode),check(not activated or livemode));
create table public.ks_roomba_trial_attempts(slot text primary key,admin_id uuid not null,reseller_id text not null,state text not null);
create table public.ks_preview_paid_fulfillments(user_id uuid not null);
create table public.ks_payment_receipts(user_id uuid not null,livemode boolean not null);
create table public.ks_live_checkout_requests(user_id uuid not null,livemode boolean not null default true,checkout_session_id text,expires_epoch bigint not null);
create table public.ks_checkout_requests(user_id uuid not null,livemode boolean not null,checkout_session_id text,expires_epoch bigint not null);
create table public.ks_live_provisioning_attempts(user_id uuid not null);
-- The seven actual production reservation tables have different additional fields.
-- Their reseller ID uniqueness and common reservation trigger are reproduced here.
create table public.ks_live_reseller_dispatches(reseller_id text primary key,attempt_id uuid not null unique);
create table public.ks_preview_reseller_dispatches(reseller_id text primary key,attempt_id uuid not null unique);
create table public.ks_setup_review_reseller_slots(reseller_id text primary key,claim_id uuid not null unique);
create table public.ks_crm_renewal_reseller_slots(reseller_id text primary key,operation_id uuid not null unique);
create table public.ks_crm_live_renewal_reseller_slots(reseller_id text primary key,operation_id uuid not null unique);
create table public.ks_crm_order_renewal_reseller_slots(reseller_id text primary key,operation_id uuid not null unique);
create table public.ks_paid_renewal_send_reseller_slots(reseller_id text primary key,operation_id uuid not null unique);
grant usage on schema auth to service_role;
grant select on auth.users to service_role;
grant select,insert,update,delete on all tables in schema public to service_role;
do $$declare x record;begin for x in select tablename from pg_tables where schemaname='public' loop execute format('alter table public.%I enable row level security',x.tablename);end loop;end$$;
