-- Candidate for an isolated Stripe sandbox database. Install explicitly.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table public.ks_24_month_sandbox_receipts (
  checkout_session_id text primary key check (checkout_session_id ~ '^cs_test_[A-Za-z0-9]+$'),
  payment_intent_id text not null unique check (payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
  user_id uuid not null references auth.users(id) on delete restrict,
  livemode boolean not null default false check (not livemode),
  duration_months integer not null check (duration_months = 24),
  connections integer not null check (connections between 1 and 5),
  amount_cents integer not null,
  currency text not null check (currency = 'usd'),
  recorded_at timestamptz not null default now(),
  check (amount_cents = (array[17000, 29500, 42500, 55000, 67500])[connections])
);

alter table public.ks_24_month_sandbox_receipts enable row level security;
revoke all on table public.ks_24_month_sandbox_receipts from public, anon, authenticated, service_role;
grant select, insert on table public.ks_24_month_sandbox_receipts to service_role;
commit;
