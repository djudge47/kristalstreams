-- Isolated rehearsal candidate. No live route, automatic migration or worker grant.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table public.ks_calendar_checkout_packages (
  connections integer primary key check (connections between 1 and 5),
  provider_package_id text not null unique check (provider_package_id ~ '^[1-9][0-9]{0,14}$'),
  provider_fingerprint text not null check (provider_fingerprint ~ '^[a-f0-9]{64}$')
);

create table public.ks_calendar_checkout_receipts (
  checkout_session_id text primary key check (checkout_session_id ~ '^cs_live_[A-Za-z0-9]{1,192}$'),
  payment_intent_id text not null unique check (payment_intent_id ~ '^pi_[A-Za-z0-9]{1,192}$'),
  user_id uuid not null references auth.users(id) on delete restrict,
  connections integer not null check (connections between 1 and 5),
  duration_months integer not null check (duration_months = 24),
  amount_cents integer not null check (amount_cents = (array[17000,29500,42500,55000,67500])[connections]),
  currency text not null check (currency = 'usd'),
  recorded_at timestamptz not null default now()
);

create table public.ks_calendar_setup_queue (
  checkout_session_id text primary key references public.ks_calendar_checkout_receipts(checkout_session_id) on delete restrict,
  provider_package_id text not null check (provider_package_id ~ '^[1-9][0-9]{0,14}$'),
  provider_fingerprint text not null check (provider_fingerprint ~ '^[a-f0-9]{64}$'),
  queued_at timestamptz not null default now()
);

alter table public.ks_calendar_checkout_packages enable row level security;
alter table public.ks_calendar_checkout_receipts enable row level security;
alter table public.ks_calendar_setup_queue enable row level security;
revoke all on public.ks_calendar_checkout_packages, public.ks_calendar_checkout_receipts, public.ks_calendar_setup_queue
  from public, anon, authenticated, service_role;
grant select on public.ks_calendar_checkout_packages to service_role;
grant select, insert on public.ks_calendar_checkout_receipts, public.ks_calendar_setup_queue to service_role;

-- Caller supplies an already verified, settled payment and its server-side
-- checkout binding. These writes record payment and package selection only.
create function public.ks_record_calendar_checkout(
  p_session text, p_intent text, p_owner uuid, p_connections integer,
  p_duration_months integer, p_amount_cents integer, p_currency text
) returns jsonb
language plpgsql security invoker set search_path = '' as $record$
declare
  receipt public.ks_calendar_checkout_receipts%rowtype;
  package public.ks_calendar_checkout_packages%rowtype;
  queued public.ks_calendar_setup_queue%rowtype;
  inserted_count integer;
begin
  insert into public.ks_calendar_checkout_receipts
    (checkout_session_id, payment_intent_id, user_id, connections, duration_months, amount_cents, currency)
  values (p_session, p_intent, p_owner, p_connections, p_duration_months, p_amount_cents, p_currency)
  on conflict do nothing;
  get diagnostics inserted_count = row_count;

  select * into receipt from public.ks_calendar_checkout_receipts where checkout_session_id = p_session;
  if not found or (receipt.payment_intent_id, receipt.user_id, receipt.connections,
    receipt.duration_months, receipt.amount_cents, receipt.currency) is distinct from
    (p_intent, p_owner, p_connections, p_duration_months, p_amount_cents, p_currency) then
    raise exception 'calendar_receipt_binding_conflict';
  end if;

  if inserted_count = 1 then
    select * into package from public.ks_calendar_checkout_packages where connections = receipt.connections;
    if not found then raise exception 'calendar_package_not_configured'; end if;
    insert into public.ks_calendar_setup_queue (checkout_session_id, provider_package_id, provider_fingerprint)
    values (p_session, package.provider_package_id, package.provider_fingerprint);
  end if;

  select * into queued from public.ks_calendar_setup_queue where checkout_session_id = p_session;
  if not found then raise exception 'calendar_queue_binding_missing'; end if;
  return jsonb_build_object(
    'payment_recorded', true, 'order_queued', true, 'replayed', inserted_count = 0,
    'provider_package_id', queued.provider_package_id, 'duration_months', receipt.duration_months,
    'activation_performed', false
  );
end;
$record$;
revoke all on function public.ks_record_calendar_checkout(text,text,uuid,integer,integer,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.ks_record_calendar_checkout(text,text,uuid,integer,integer,integer,text) to service_role;
commit;
