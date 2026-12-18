-- DISPOSABLE POSTGRES REHEARSAL ONLY. Deliberately not a Supabase migration.
-- The harness verifies a newly initialized, loopback-only 15.14 cluster.
begin;
do $$begin
 if current_setting('ks.paid_choice_disposable_ack',true) is distinct from 'synthetic-paid-choice-native-v1'
 or current_database()<>'postgres' or current_setting('listen_addresses')<>'127.0.0.1'
 or session_user<>'postgres' then raise exception 'disposable_fixture_required';end if;
end$$;
create schema ks_paid_choice_private;
revoke all on schema ks_paid_choice_private from public,anon,authenticated,service_role,ks_auto_order_worker;

create function ks_paid_choice_private.envelope_valid(e jsonb) returns boolean
language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_typeof(e)='object' and (select count(*) from jsonb_object_keys(case when jsonb_typeof(e)='object' then e else '{}'::jsonb end))=5
 and e->'version'='1'::jsonb and jsonb_typeof(e->'keyId')='string' and e->>'keyId'~'^[A-Za-z0-9_-]{1,32}$'
 and jsonb_typeof(e->'iv')='string' and e->>'iv'~'^[A-Za-z0-9+/]{16}$'
 and jsonb_typeof(e->'tag')='string' and e->>'tag'~'^[A-Za-z0-9+/]{22}==$'
 and jsonb_typeof(e->'ciphertext')='string' and length(e->>'ciphertext') between 4 and 2048 and e->>'ciphertext'~'^[A-Za-z0-9+/]+={0,2}$',false)
$$;
-- The canonical order digest matches paidChoiceOrderDigest in the JS adapter.
-- It is derived from the trusted checkout row, never the customer's price.
create function ks_paid_choice_private.order_digest(tier text,connections integer,days integer,cents integer)
returns text language sql immutable strict security invoker set search_path='' as $$
 select case when tier in ('bronze','silver','gold','platinum') and connections between 1 and 5 and days>0 and cents>0 then
 encode(sha256(convert_to(format('["ks-paid-choice-v1","new_service",true,1,"https://kristalstream.com","usd","%s",%s,"%s",%s,%s]',tier,connections,
 case tier when 'bronze' then 'monthly' when 'silver' then '3 months' when 'gold' then '6 months' when 'platinum' then 'yearly' end,days,cents),'UTF8')),'hex') end
$$;
create table ks_paid_choice_private.reservations(
 choice_id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,request_id uuid not null,
 order_digest text not null check(order_digest~'^[a-f0-9]{64}$'),
 envelope jsonb not null check(ks_paid_choice_private.envelope_valid(envelope)),
 checkout_session_id text unique references public.ks_setup_purchase_intents(checkout_session_id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 unique(owner_id,request_id),
 foreign key(owner_id,request_id) references public.ks_live_checkout_requests(user_id,request_id) on delete restrict,
 check(checkout_session_id is null or (length(checkout_session_id)<=200 and checkout_session_id~'^cs_live_[A-Za-z0-9]+$'))
);
alter table ks_paid_choice_private.reservations enable row level security;
revoke all on ks_paid_choice_private.reservations from public,anon,authenticated,service_role,ks_auto_order_worker;

create function ks_paid_choice_private.guard_change() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'paid_choice_retention_requires_review';end if;
 if (new.choice_id,new.owner_id,new.request_id,new.order_digest,new.envelope,new.created_at) is distinct from (old.choice_id,old.owner_id,old.request_id,old.order_digest,old.envelope,old.created_at)
 or old.checkout_session_id is not null or new.checkout_session_id is null then raise exception 'paid_choice_immutable';end if;
 if not exists(select 1 from public.ks_live_checkout_requests r join public.ks_setup_purchase_intents i on i.checkout_session_id=r.checkout_session_id
  where r.user_id=new.owner_id and r.request_id=new.request_id and r.checkout_session_id=new.checkout_session_id and r.kind='new_service' and r.livemode and r.binding_version=1
  and i.user_id=new.owner_id and i.kind='new_service' and i.new_service_attested and i.source='authenticated_checkout' and i.captured_at=r.bound_at) then raise exception 'paid_choice_binding_changed';end if;
 return new;
end$$;
create trigger paid_choice_immutable before update or delete on ks_paid_choice_private.reservations for each row execute function ks_paid_choice_private.guard_change();

create function public.ks_reserve_public_new_checkout_with_choice(
 p_user_id uuid,p_request_id uuid,p_tier text,p_connections integer,p_kind text,p_origin text,p_email text,
 p_reseller text,p_package text,p_fingerprint text,p_cost bigint,p_balance bigint,p_checked_at timestamptz,
 p_order_digest text,p_choice_envelope jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c ks_paid_choice_private.reservations%rowtype; saved jsonb; prior boolean; row_xid text;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_user_id is null or p_request_id is null or p_kind is distinct from 'new_service' or p_origin is distinct from 'https://kristalstream.com'
 or p_order_digest is null or p_order_digest!~'^[a-f0-9]{64}$' or (p_choice_envelope is not null and not ks_paid_choice_private.envelope_valid(p_choice_envelope)) then raise exception 'paid_choice_invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended('ks-paid-choice-v1:'||p_user_id::text||':'||p_request_id::text,0));
 select * into c from ks_paid_choice_private.reservations where owner_id=p_user_id and request_id=p_request_id;
 prior:=found;
 if prior and c.order_digest is distinct from p_order_digest then raise exception 'paid_choice_order_changed';end if;
 if not prior and (p_choice_envelope is null or exists(select 1 from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id)) then raise exception 'paid_choice_new_request_required';end if;
 -- Existing provider quote, capacity, owner and hold checks remain mandatory.
 saved:=public.ks_reserve_public_new_checkout(p_user_id,p_request_id,p_tier,p_connections,p_kind,p_origin,p_email,p_reseller,p_package,p_fingerprint,p_cost,p_balance,p_checked_at);
 if saved->>'user_id' is distinct from p_user_id::text or saved->>'request_id' is distinct from p_request_id::text or saved->>'kind' is distinct from 'new_service'
 or saved->'livemode' is distinct from 'true'::jsonb or saved->'binding_version' is distinct from '1'::jsonb or saved->>'currency' is distinct from 'usd'
 or saved->>'return_origin' is distinct from p_origin or saved->>'tier' is distinct from p_tier or (saved->>'connections')::int is distinct from p_connections
 or saved->>'renewal_customer_id' is not null or saved->>'renewal_external_id' is not null
 or ks_paid_choice_private.order_digest(saved->>'tier',(saved->>'connections')::int,(saved->>'duration_days')::int,(saved->>'amount_cents')::int) is distinct from p_order_digest then raise exception 'paid_choice_order_changed';end if;
 if not prior then
  -- The old reservation path does INSERT ... ON CONFLICT DO NOTHING and no
  -- update. Require its row to have been created in this same top-level
  -- transaction. This fails closed if a legacy caller won the race between
  -- our absence check and that INSERT (or if a subtransaction is involved).
  select r.xmin::text into row_xid from public.ks_live_checkout_requests r where r.user_id=p_user_id and r.request_id=p_request_id;
  if row_xid is distinct from mod(pg_current_xact_id()::text::numeric,4294967296::numeric)::text or saved->>'checkout_session_id' is not null then raise exception 'paid_choice_legacy_request';end if;
  insert into ks_paid_choice_private.reservations(owner_id,request_id,order_digest,envelope) values(p_user_id,p_request_id,p_order_digest,p_choice_envelope) returning * into c;
 end if;
 if c.checkout_session_id is distinct from saved->>'checkout_session_id' then raise exception 'paid_choice_binding_changed';end if;
 return jsonb_build_object('request',saved,'reservation',to_jsonb(c));
end$$;

create function public.ks_bind_public_new_checkout_with_choice(p_user_id uuid,p_request_id uuid,p_session_id text,p_order_digest text,p_choice_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c ks_paid_choice_private.reservations%rowtype; saved jsonb;
begin
 if p_user_id is null or p_request_id is null or p_choice_id is null or p_session_id is null or length(p_session_id)>200 or p_session_id!~'^cs_live_[A-Za-z0-9]+$' then raise exception 'paid_choice_invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended('ks-paid-choice-v1:'||p_user_id::text||':'||p_request_id::text,0));
 select * into c from ks_paid_choice_private.reservations where owner_id=p_user_id and request_id=p_request_id;
 if not found or c.choice_id is distinct from p_choice_id or c.order_digest is distinct from p_order_digest or (c.checkout_session_id is not null and c.checkout_session_id is distinct from p_session_id) then raise exception 'paid_choice_binding_changed';end if;
 saved:=public.ks_bind_public_new_checkout(p_user_id,p_request_id,p_session_id);
 if saved->'request'->>'checkout_session_id' is distinct from p_session_id or saved->'request'->>'user_id' is distinct from p_user_id::text or saved->'request'->>'request_id' is distinct from p_request_id::text or saved->'intent'->>'checkout_session_id' is distinct from p_session_id or saved->'intent'->>'user_id' is distinct from p_user_id::text then raise exception 'paid_choice_binding_changed';end if;
 if c.checkout_session_id is null then update ks_paid_choice_private.reservations set checkout_session_id=p_session_id where choice_id=p_choice_id returning * into c;end if;
 return saved||jsonb_build_object('reservation',to_jsonb(c));
end$$;

-- Only the existing direct worker login may call a private receipt-gated
-- reader. Its NOLOGIN owner has just SELECT on the four required tables;
-- no membership is granted to worker/service/anonymous roles. In production
-- a separately reviewed role-install script is required (not this fixture).
create role ks_paid_choice_fixture_reader nologin noinherit bypassrls;
grant usage on schema ks_paid_choice_private,public,auth to ks_paid_choice_fixture_reader;
grant select on ks_paid_choice_private.reservations,public.ks_live_checkout_requests,public.ks_setup_purchase_intents,public.ks_payment_receipts to ks_paid_choice_fixture_reader;
grant execute on function auth.uid() to ks_paid_choice_fixture_reader;
grant execute on function ks_paid_choice_private.order_digest(text,integer,integer,integer) to ks_paid_choice_fixture_reader;
create function ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment(p_owner uuid,p_request_id uuid,p_session_id text,p_payment_intent_id text,p_order_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c ks_paid_choice_private.reservations%rowtype; r public.ks_live_checkout_requests%rowtype; i public.ks_setup_purchase_intents%rowtype; p public.ks_payment_receipts%rowtype;
begin
 if session_user<>'ks_auto_order_worker' or auth.uid() is not null then raise exception 'paid_choice_worker_required';end if;
 select * into c from ks_paid_choice_private.reservations where owner_id=p_owner and request_id=p_request_id and checkout_session_id=p_session_id and order_digest=p_order_digest;
 if not found then raise exception 'paid_choice_receipt_required';end if;
 select * into r from public.ks_live_checkout_requests where user_id=p_owner and request_id=p_request_id and checkout_session_id=p_session_id and kind='new_service' and livemode and binding_version=1 and return_origin='https://kristalstream.com' and renewal_customer_id is null and renewal_external_id is null;
 if not found then raise exception 'paid_choice_receipt_required';end if;
 select * into i from public.ks_setup_purchase_intents where checkout_session_id=p_session_id and user_id=p_owner and kind='new_service' and new_service_attested and source='authenticated_checkout' and captured_at=r.bound_at;
 if not found then raise exception 'paid_choice_receipt_required';end if;
 select * into p from public.ks_payment_receipts where checkout_session_id=p_session_id and payment_intent_id=p_payment_intent_id and user_id=p_owner and livemode and tier=r.tier and connections=r.connections and duration_days=r.duration_days and amount_cents=r.amount_cents and currency='usd';
 if not found or ks_paid_choice_private.order_digest(r.tier,r.connections,r.duration_days,r.amount_cents) is distinct from p_order_digest then raise exception 'paid_choice_receipt_required';end if;
 return jsonb_build_object('reservation',to_jsonb(c),'receipt',jsonb_build_object('checkout_session_id',p.checkout_session_id,'payment_intent_id',p.payment_intent_id,'user_id',p.user_id,'livemode',p.livemode,'tier',p.tier,'connections',p.connections,'duration_days',p.duration_days,'amount_cents',p.amount_cents,'currency',p.currency));
end$$;
-- Grant CREATE to allow transfer of ownership, then remove it immediately.
grant create on schema ks_paid_choice_private to ks_paid_choice_fixture_reader;
alter function ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment(uuid,uuid,text,text,text) owner to ks_paid_choice_fixture_reader;
revoke create on schema ks_paid_choice_private from ks_paid_choice_fixture_reader;
revoke all on all functions in schema ks_paid_choice_private from public,anon,authenticated,service_role,ks_auto_order_worker;
grant usage on schema ks_paid_choice_private to service_role,ks_auto_order_worker;
grant select,insert on ks_paid_choice_private.reservations to service_role;
grant update(checkout_session_id) on ks_paid_choice_private.reservations to service_role;
grant execute on function ks_paid_choice_private.envelope_valid(jsonb),ks_paid_choice_private.order_digest(text,integer,integer,integer),ks_paid_choice_private.guard_change() to service_role;
grant execute on function ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment(uuid,uuid,text,text,text) to ks_auto_order_worker;
revoke all on function public.ks_reserve_public_new_checkout_with_choice(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz,text,jsonb),public.ks_bind_public_new_checkout_with_choice(uuid,uuid,text,text,uuid) from public,anon,authenticated,service_role,ks_auto_order_worker;
grant execute on function public.ks_reserve_public_new_checkout_with_choice(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz,text,jsonb),public.ks_bind_public_new_checkout_with_choice(uuid,uuid,text,text,uuid) to service_role;
commit;
