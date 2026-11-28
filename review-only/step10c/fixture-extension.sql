-- Disposable fixture extension. Not production DDL.
do $$begin if current_database()<>'ks_disposable_saved_order_test' or current_setting('server_version_num')<>'150014' then raise exception 'disposable_pg15_required';end if;end$$;
create schema extensions;
create extension pgcrypto with schema extensions;
create table public.ks_preview_paid_orders(checkout_session_id text primary key,fulfillment_status text not null default 'awaiting_activation',queued_at timestamptz not null default now());
alter table public.ks_preview_provisioning_attempts
 add column attempt_id uuid primary key,add column payment_intent_id text,add column binding_hash text,
 add column package_id text,add column package_months int,add column connections int,add column expected_credits numeric,
 add column bouquet_ids integer[],add column login_envelope jsonb,add column username_hash text,
 add column claim_token uuid default gen_random_uuid(),add column provider_line_id text,add column provider_expires_at timestamptz,
 add column updated_at timestamptz default now(),add column created_at timestamptz default now();
alter table public.ks_preview_provisioning_attempts alter column state set default 'reserved';
alter table public.ks_preview_provisioning_attempts add unique(checkout_session_id);
alter table public.ks_preview_paid_fulfillments add column checkout_session_id text,add column attempt_id uuid;
create table public.ks_preview_streaming_logins(attempt_id uuid);
CREATE OR REPLACE FUNCTION public.ks_guard_preview_provisioning()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin

 if tg_op='UPDATE' then

  if (
  to_jsonb(new)-array[
   'state','provider_line_id',
   'provider_expires_at','updated_at'
  ]
  ) is distinct from (
  to_jsonb(old)-array[
   'state','provider_line_id',
   'provider_expires_at','updated_at'
  ]
  ) then
   raise exception 'immutable_attempt_binding';
  end if;

  if not (
   (old.state='reserved' and new.state='dispatching')
   or (
   old.state='dispatching'
   and new.state in (
    'provider_verified','reconciliation_required'
   )
   )
   or (
   old.state='provider_verified'
   and new.state='credentials_ready'
   )
  ) then
   raise exception 'invalid_attempt_transition';
  end if;

  if old.state <> 'dispatching'
  and (
   new.provider_line_id is distinct from old.provider_line_id
   or new.provider_expires_at is distinct from old.provider_expires_at
  ) then
   raise exception 'immutable_provider_result';
  end if;

 elsif new.state <> 'reserved'
 or new.provider_line_id is not null
 or new.provider_expires_at is not null then

  raise exception 'reserved_attempt_required';

 end if;

 new.updated_at := now();
 return new;

end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_queue_preview_paid_order(p_session_id text, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  receipt public.ks_payment_receipts%rowtype;
  prices integer[];
  days integer;
  inserted integer; saved_status text;
begin
  if p_session_id is null or p_user_id is null then raise exception 'verified_test_receipt_required'; end if;
  select * into receipt from public.ks_payment_receipts where checkout_session_id = p_session_id for update;
  if not found or receipt.user_id is distinct from p_user_id or receipt.livemode is distinct from false
    or receipt.activated is distinct from false or receipt.expires_at is not null
    or receipt.currency is distinct from 'usd' or receipt.connections not between 1 and 5 then
    raise exception 'verified_test_receipt_required';
  end if;
  case receipt.tier
    when 'bronze' then prices := array[2000,3500,5000,6500,8000]; days := 30;
    when 'silver' then prices := array[4500,7500,11000,14000,17500]; days := 90;
    when 'gold' then prices := array[6000,10500,15000,19500,24000]; days := 180;
    when 'platinum' then prices := array[9500,16500,23500,30500,37500]; days := 365;
    else raise exception 'verified_test_receipt_required';
  end case;
  if receipt.amount_cents is distinct from prices[receipt.connections] or receipt.duration_days is distinct from days then
    raise exception 'verified_test_receipt_required';
  end if;
  insert into public.ks_preview_paid_orders(checkout_session_id) values(receipt.checkout_session_id) on conflict do nothing;
  get diagnostics inserted = row_count;
  select fulfillment_status into saved_status from public.ks_preview_paid_orders where checkout_session_id=receipt.checkout_session_id;
  if saved_status='setup_complete' and not exists(select 1 from public.ks_preview_paid_fulfillments f join public.ks_preview_provisioning_attempts a using(attempt_id) join public.ks_preview_streaming_logins l using(attempt_id) where f.checkout_session_id=receipt.checkout_session_id and f.user_id=receipt.user_id and a.state='credentials_ready') then raise exception 'completion_binding_required'; end if;
  return jsonb_build_object('ok',true,'order_status',saved_status,'test_mode',true,'provider_activated',saved_status='setup_complete','replayed',inserted = 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_reserve_preview_provisioning(p_attempt_id uuid, p_session_id text, p_user_id uuid, p_binding_hash text, p_reseller_id text, p_package_id text, p_months integer, p_connections integer, p_credits numeric, p_bouquets integer[], p_envelope jsonb, p_username_hash text, p_new_customer_confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  r public.ks_payment_receipts%rowtype; a public.ks_preview_provisioning_attempts%rowtype;
  prices integer[]; days integer; months integer; fresh boolean := false;
begin
  if p_new_customer_confirmed is distinct from true or p_user_id is null or p_attempt_id is null then raise exception 'new_customer_review_required'; end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=p_session_id for update;
  if not found or r.user_id is distinct from p_user_id or r.livemode is distinct from false or r.activated is distinct from false
    or r.expires_at is not null or r.currency <> 'usd' or r.connections <> p_connections
    or not exists(select 1 from public.ks_preview_paid_orders where checkout_session_id=p_session_id) then raise exception 'verified_pending_test_receipt_required'; end if;
  case r.tier
    when 'bronze' then prices:=array[2000,3500,5000,6500,8000];days:=30;months:=1;
    when 'silver' then prices:=array[4500,7500,11000,14000,17500];days:=90;months:=3;
    when 'gold' then prices:=array[6000,10500,15000,19500,24000];days:=180;months:=6;
    when 'platinum' then prices:=array[9500,16500,23500,30500,37500];days:=365;months:=12;
    else raise exception 'invalid_receipt';
  end case;
  if r.amount_cents is distinct from prices[r.connections] or r.duration_days <> days or p_months is distinct from months
    or p_binding_hash is null or p_binding_hash !~ '^[a-f0-9]{64}$' or p_username_hash is null or p_username_hash !~ '^[a-f0-9]{64}$'
    or p_reseller_id is null or p_package_id is null or p_credits is null or p_credits <= 0 or p_credits > 1000000
    or p_bouquets is null or cardinality(p_bouquets) not between 1 and 2000
    or exists(select 1 from unnest(p_bouquets) b where b is null or b <= 0)
    or cardinality(p_bouquets) <> (select count(distinct b) from unnest(p_bouquets) b)
    or p_envelope is null or jsonb_typeof(p_envelope) <> 'object'
    or (select array_agg(k order by k) from jsonb_object_keys(p_envelope) k) is distinct from array['ciphertext','iv','keyId','tag','version']::text[]
    or p_envelope->>'version' is distinct from '1' or coalesce(p_envelope->>'keyId','') !~ '^[A-Za-z0-9_-]{1,32}$'
    or coalesce(p_envelope->>'iv','') !~ '^[A-Za-z0-9+/]{16}$' or coalesce(p_envelope->>'tag','') !~ '^[A-Za-z0-9+/]{22}==$'
    or length(p_envelope->>'ciphertext') not between 32 and 2048 or coalesce(p_envelope->>'ciphertext','') !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'invalid_attempt_binding'; end if;
  -- This operator identity is not a purchaser/line binding. Conservatively require separate review of any prior trial activity.
  if exists(select 1 from public.ks_roomba_trial_attempts where admin_id=p_user_id) then raise exception 'prior_trial_activity_requires_review'; end if;
  select * into a from public.ks_preview_provisioning_attempts where checkout_session_id=p_session_id for update;
  if found then
    if a.user_id is distinct from p_user_id or a.binding_hash is distinct from p_binding_hash
      or a.reseller_id is distinct from p_reseller_id or a.package_id is distinct from p_package_id
      or a.package_months is distinct from p_months or a.connections is distinct from p_connections
      or a.expected_credits is distinct from p_credits or a.bouquet_ids is distinct from p_bouquets
      or a.username_hash is distinct from p_username_hash then raise exception 'attempt_binding_changed'; end if;
  else
    insert into public.ks_preview_provisioning_attempts(attempt_id,checkout_session_id,user_id,payment_intent_id,binding_hash,
      reseller_id,package_id,package_months,connections,expected_credits,bouquet_ids,login_envelope,username_hash)
    values(p_attempt_id,p_session_id,p_user_id,r.payment_intent_id,p_binding_hash,p_reseller_id,p_package_id,p_months,p_connections,p_credits,p_bouquets,p_envelope,p_username_hash)
    returning * into a; fresh:=true;
  end if;
  return jsonb_build_object('fresh',fresh,'attemptId',a.attempt_id,'state',a.state,'claimToken',a.claim_token);
end; $function$;

create trigger ks_guard_preview_provisioning before insert or update on public.ks_preview_provisioning_attempts for each row execute function public.ks_guard_preview_provisioning();
revoke all on function public.ks_queue_preview_paid_order(text,uuid),public.ks_reserve_preview_provisioning(uuid,text,uuid,text,text,text,integer,integer,numeric,integer[],jsonb,text,boolean) from public,anon,authenticated,service_role;
