-- Disposable database rehearsal. Not a production migration or deployed API.
do $$begin if current_database()<>'ks_trial_fixture' then raise exception 'fixture_database_required';end if;end$$;
create schema ks_trial_fixture_private;
revoke all on schema ks_trial_fixture_private from public,anon,authenticated;
grant usage on schema ks_trial_fixture_private to service_role;
create table ks_trial_fixture_private.control(singleton boolean primary key default true check(singleton),enabled boolean not null default false,reseller_id text check(reseller_id ~ '^[1-9][0-9]{0,14}$'),actor uuid references auth.users(id),daily_limit integer not null default 1 check(daily_limit between 1 and 100));
insert into ks_trial_fixture_private.control(singleton) values(true);
create table ks_trial_fixture_private.attempts(
 attempt_id uuid primary key,owner_id uuid not null unique,email_hash text not null unique check(email_hash ~ '^[a-f0-9]{64}$'),confirmed_at timestamptz not null,
 username_hash text not null unique check(username_hash ~ '^[a-f0-9]{64}$'),reseller_id text not null check(reseller_id ~ '^[1-9][0-9]{0,14}$'),bouquet_ids integer[] not null check(cardinality(bouquet_ids) between 1 and 2000),balance_before bigint not null check(balance_before between 0 and 1000000000000),
 login_envelope jsonb not null check(jsonb_typeof(login_envelope)='object' and login_envelope->>'v'='1' and login_envelope->>'iv' ~ '^[A-Za-z0-9_-]{16}$' and login_envelope->>'tag' ~ '^[A-Za-z0-9_-]{22}$' and login_envelope ?& array['v','iv','tag','ciphertext'] and jsonb_typeof(login_envelope->'iv')='string' and jsonb_typeof(login_envelope->'tag')='string' and jsonb_typeof(login_envelope->'ciphertext')='string' and length(login_envelope->>'ciphertext') between 1 and 512 and login_envelope->>'ciphertext' ~ '^[A-Za-z0-9_-]+$' and login_envelope - array['v','iv','tag','ciphertext']='{}'::jsonb),
 dispatch_at timestamptz not null,state text not null default 'dispatching' check(state in ('dispatching','reconciliation_required','provider_verified','credentials_ready')),
 line_id text unique check(line_id ~ '^[1-9][0-9]{0,14}$'),expires_at timestamptz,crm_id uuid unique references public.iptv_customers(id) on delete restrict,created_at timestamptz not null default clock_timestamp(),
 check((state in ('dispatching','reconciliation_required') and line_id is null and expires_at is null and crm_id is null) or (state='provider_verified' and line_id is not null and expires_at is not null and crm_id is null) or (state='credentials_ready' and line_id is not null and expires_at is not null and crm_id is not null))
);
create table public.ks_trial_self_service_reseller_slots(reseller_id text primary key check(reseller_id~'^[1-9][0-9]{0,14}$'),attempt_id uuid not null unique references ks_trial_fixture_private.attempts(attempt_id) on delete restrict);
create table ks_trial_fixture_private.outbox(attempt_id uuid primary key references ks_trial_fixture_private.attempts(attempt_id) on delete restrict,owner_id uuid not null,recipient text not null,payload jsonb not null,created_at timestamptz not null default clock_timestamp());
-- No client RPC, no public read or write access. Existing server reservation readers
-- need SELECT on the slot table. The fixture service role models the trusted worker.
alter table ks_trial_fixture_private.control enable row level security;
alter table ks_trial_fixture_private.attempts enable row level security;
alter table ks_trial_fixture_private.outbox enable row level security;
alter table public.ks_trial_self_service_reseller_slots enable row level security;
revoke all on all tables in schema ks_trial_fixture_private from public,anon,authenticated,service_role;
revoke all on public.ks_trial_self_service_reseller_slots from public,anon,authenticated,service_role;
grant select on ks_trial_fixture_private.control to service_role;
grant select,insert,update on ks_trial_fixture_private.attempts to service_role;
grant select,insert on ks_trial_fixture_private.outbox to service_role;
grant select,insert,delete on public.ks_trial_self_service_reseller_slots to service_role;
-- Only the fixture administrator changes control settings. Service role needs
-- row-lock permission on the singleton but cannot change its configuration.
-- Use an advisory xact lock for global daily-limit serialization instead.
create function ks_trial_fixture_private.confirmed(i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id=(i->>'ownerId')::uuid and u.is_anonymous=false and u.email_confirmed_at is not null and u.email_confirmed_at=(i->>'confirmedAt')::timestamptz and u.email_confirmed_at<=statement_timestamp() and lower(btrim(u.email))=i->>'email' and lower(btrim(p.email))=i->>'email' and i->>'emailHash'~'^[a-f0-9]{64}$')
$$;
create function ks_trial_fixture_private.eligible(i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select ks_trial_fixture_private.confirmed(i) and exists(select 1 from public.profiles p where p.id=(i->>'ownerId')::uuid and p.subscription_status='inactive' and p.subscription_tier is distinct from 'demo' and p.active_connections=0 and p.subscription_expires_at is null and p.stripe_checkout_session_id is null and p.stripe_payment_intent_id is null)
 and not exists(select 1 from public.ks_crm_portal_links where user_id=(i->>'ownerId')::uuid)
 and not exists(select 1 from public.iptv_customers where lower(btrim(email))=i->>'email')
 and not exists(select 1 from public.ks_trial_requests where livemode and (user_id=(i->>'ownerId')::uuid or lower(btrim(customer_email))=i->>'email'))
 and not exists(select 1 from public.ks_roomba_trial_attempts where admin_id=(i->>'ownerId')::uuid)
 and not exists(select 1 from public.ks_preview_paid_fulfillments where user_id=(i->>'ownerId')::uuid)
 and not exists(select 1 from public.ks_payment_receipts where user_id=(i->>'ownerId')::uuid and livemode)
 and not exists(select 1 from public.ks_live_provisioning_attempts where user_id=(i->>'ownerId')::uuid)
 and not exists(select 1 from public.ks_live_checkout_requests where user_id=(i->>'ownerId')::uuid and livemode and (checkout_session_id is not null or expires_epoch>extract(epoch from statement_timestamp())))
 and not exists(select 1 from public.ks_checkout_requests where user_id=(i->>'ownerId')::uuid and livemode and (checkout_session_id is not null or expires_epoch>extract(epoch from statement_timestamp())))
$$;
create function ks_trial_fixture_private.bound(a ks_trial_fixture_private.attempts,i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(a.owner_id=(i->>'ownerId')::uuid and a.email_hash=i->>'emailHash' and a.confirmed_at=(i->>'confirmedAt')::timestamptz and ks_trial_fixture_private.confirmed(i),false)
$$;
create function ks_trial_fixture_private.as_json(a ks_trial_fixture_private.attempts) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('attemptId',a.attempt_id,'ownerId',a.owner_id,'emailHash',a.email_hash,'usernameHash',a.username_hash,'resellerId',a.reseller_id,'bouquetIds',a.bouquet_ids,'balanceBefore',a.balance_before::text,'dispatchAt',(extract(epoch from a.dispatch_at)*1000)::bigint,'loginEnvelope',a.login_envelope,'state',a.state,'lineId',a.line_id,'expiresAt',to_char(a.expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;
create function ks_trial_fixture_private.inspect(i jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a ks_trial_fixture_private.attempts%rowtype;
begin
 if not ks_trial_fixture_private.confirmed(i) then return jsonb_build_object('state','ineligible');end if;
 select * into a from ks_trial_fixture_private.attempts where owner_id=(i->>'ownerId')::uuid;
 if found then if not ks_trial_fixture_private.bound(a,i) then return jsonb_build_object('state','ineligible');end if; if a.state='credentials_ready' and a.expires_at>clock_timestamp() and ks_trial_fixture_private.read_login(i,a.attempt_id) is null then return jsonb_build_object('state','ineligible');end if;return jsonb_build_object('state','existing','attempt',ks_trial_fixture_private.as_json(a));end if;
 if exists(select 1 from ks_trial_fixture_private.attempts where email_hash=i->>'emailHash') or not ks_trial_fixture_private.eligible(i) then return jsonb_build_object('state','ineligible');end if;
 return jsonb_build_object('state','eligible');
end$$;
create function ks_trial_fixture_private.claim(v jsonb,i jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
declare ctl ks_trial_fixture_private.control%rowtype; started timestamptz; b integer[];
begin
 if current_setting('transaction_isolation')<>'read committed' or current_database()<>'ks_trial_fixture' then return false;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-self-service-trial-daily/v1',0)) then return false;end if;
 perform 1 from public.profiles where id=(i->>'ownerId')::uuid for update;
 select * into ctl from ks_trial_fixture_private.control where singleton;
 if not ctl.enabled or ctl.actor is null or ctl.reseller_id is distinct from v->>'resellerId' or not exists(select 1 from auth.users where id=ctl.actor and is_anonymous=false and email_confirmed_at is not null) then return false;end if;
 if not ks_trial_fixture_private.eligible(i) or v->>'ownerId' is distinct from i->>'ownerId' or v->>'emailHash' is distinct from i->>'emailHash' then return false;end if;
 if exists(select 1 from public.ks_roomba_trial_attempts where reseller_id=ctl.reseller_id and state in ('submitting','unknown')) then return false;end if;
 if (select count(*) from ks_trial_fixture_private.attempts where created_at>=(date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC'))>=ctl.daily_limit then return false;end if;
 started:=to_timestamp((v->>'dispatchAt')::numeric/1000);
 if started<clock_timestamp()-interval '30 seconds' or started>clock_timestamp()+interval '1 second' or v->>'packageId' is distinct from '1' or v->>'connections' is distinct from '1' or v->>'hours' is distinct from '36' or v->>'creditCostUnits' is distinct from '0' then return false;end if;
 select array_agg(x::integer order by x::integer) into b from jsonb_array_elements_text(v->'bouquetIds') x;
 if cardinality(b)<1 or cardinality(b)>2000 or b[1]<1 or cardinality(b)<>(select count(distinct k) from unnest(b) k) then return false;end if;
 begin
 insert into ks_trial_fixture_private.attempts(attempt_id,owner_id,email_hash,confirmed_at,username_hash,reseller_id,bouquet_ids,balance_before,login_envelope,dispatch_at) values((v->>'attemptId')::uuid,(i->>'ownerId')::uuid,i->>'emailHash',(i->>'confirmedAt')::timestamptz,v->>'usernameHash',ctl.reseller_id,b,(v->>'balanceBefore')::bigint,v->'loginEnvelope',started);
 insert into public.ks_trial_self_service_reseller_slots(reseller_id,attempt_id) values(ctl.reseller_id,(v->>'attemptId')::uuid);
 exception when unique_violation then return false;when raise_exception then if sqlerrm in ('reseller_reservation_busy','reseller_reserved_for_other_work') then return false;else raise;end if;end;
 return true;
end$$;
create function ks_trial_fixture_private.dispatch_ok(p_attempt uuid,i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_fixture_private.attempts a join public.ks_trial_self_service_reseller_slots s using(attempt_id,reseller_id) join ks_trial_fixture_private.control c on c.singleton and c.reseller_id=a.reseller_id where a.attempt_id=p_attempt and a.state='dispatching' and c.enabled and a.dispatch_at>=statement_timestamp()-interval '30 seconds' and ks_trial_fixture_private.bound(a,i) and ks_trial_fixture_private.eligible(i))
$$;
create function ks_trial_fixture_private.verified(p_attempt uuid,i jsonb,v jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
declare a ks_trial_fixture_private.attempts%rowtype; expiration timestamptz;
begin
 select * into a from ks_trial_fixture_private.attempts where attempt_id=p_attempt for update;
 if not found or a.state<>'dispatching' or not ks_trial_fixture_private.bound(a,i) or not exists(select 1 from public.ks_trial_self_service_reseller_slots where attempt_id=p_attempt and reseller_id=a.reseller_id) then return false;end if;
 expiration:=(v->>'expiresAt')::timestamptz;
 if v->>'connections' is distinct from '1' or v->>'lineId' !~ '^[1-9][0-9]{0,14}$' or expiration<=clock_timestamp() or abs(extract(epoch from (expiration-a.dispatch_at-interval '36 hours')))>600 then return false;end if;
 update ks_trial_fixture_private.attempts set state='provider_verified',line_id=v->>'lineId',expires_at=expiration where attempt_id=p_attempt;
 return true;
end$$;
create function ks_trial_fixture_private.uncertain(p_attempt uuid,i jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
begin update ks_trial_fixture_private.attempts a set state='reconciliation_required' where a.attempt_id=p_attempt and a.state='dispatching' and a.owner_id=(i->>'ownerId')::uuid and a.email_hash=i->>'emailHash';return found;end$$;
create function ks_trial_fixture_private.guard_slot_delete() returns trigger language plpgsql security invoker set search_path='' as $$
begin if not exists(select 1 from ks_trial_fixture_private.attempts a join ks_trial_fixture_private.outbox o using(attempt_id) where a.attempt_id=old.attempt_id and a.reseller_id=old.reseller_id and a.state='credentials_ready' and a.crm_id is not null) then raise exception 'trial_reservation_remains_locked';end if;return old;end$$;
create trigger trial_reservation_delete_guard before delete on public.ks_trial_self_service_reseller_slots for each row execute function ks_trial_fixture_private.guard_slot_delete();
create function ks_trial_fixture_private.complete(p_attempt uuid,i jsonb,v jsonb,p_username text) returns boolean language plpgsql security invoker set search_path='' as $$
declare a ks_trial_fixture_private.attempts%rowtype; ctl ks_trial_fixture_private.control%rowtype; p public.profiles%rowtype; customer uuid;
begin
 select * into p from public.profiles where id=(i->>'ownerId')::uuid for update;
 if not found then return false;end if;
 select * into a from ks_trial_fixture_private.attempts where attempt_id=p_attempt for update;
 if not found or a.state<>'provider_verified' or not ks_trial_fixture_private.bound(a,i) or not ks_trial_fixture_private.eligible(i) or a.expires_at<=clock_timestamp() or a.line_id is distinct from v->>'lineId' or a.expires_at is distinct from (v->>'expiresAt')::timestamptz or v->>'connections' is distinct from '1' or p_username !~ '^kst_[a-f0-9]{24}$' or encode(sha256(convert_to(p_username,'UTF8')),'hex') is distinct from a.username_hash then return false;end if;
 select * into ctl from ks_trial_fixture_private.control where singleton;
 if not ctl.enabled or ctl.actor is null or ctl.reseller_id is distinct from a.reseller_id or not exists(select 1 from auth.users where id=ctl.actor and is_anonymous=false and email_confirmed_at is not null) then return false;end if;
 perform 1 from public.ks_trial_self_service_reseller_slots where attempt_id=p_attempt and reseller_id=a.reseller_id;
 if not found then return false;end if;
 -- Match the production paid completion order (profile -> attempt -> CRM).
 lock table public.iptv_customers in share row exclusive mode;
 if not ks_trial_fixture_private.eligible(i) or exists(select 1 from public.iptv_customers where external_id=a.line_id::bigint or username=p_username or lower(btrim(email))=i->>'email') then return false;end if;
 insert into public.iptv_customers(external_id,username,customer_name,email,package_name,trial,connections_allowed,expiration_at,monthly_price,payment_status,account_status,source) values(a.line_id::bigint,p_username,p.full_name,i->>'email','Trial · 36 hours',true,1,a.expires_at,0,'trial','active','roomba_live_self_service_trial') returning id into customer;
 insert into public.ks_crm_portal_links(customer_id,user_id,email_at_link,confirmed_at_link,external_id,linked_by) values(customer,a.owner_id,i->>'email',a.confirmed_at,a.line_id::bigint,ctl.actor);
 insert into public.ks_trial_requests(id,user_id,livemode,customer_email,full_name,expires_at,activated) values(a.attempt_id,a.owner_id,true,i->>'email',p.full_name,a.expires_at,true);
 insert into public.iptv_customer_activity(customer_id,activity_type,title,details) values(customer,'roomba_self_service_trial','Verified 36-hour trial','Provider line verified; streaming password remains encrypted.');
 update public.profiles set subscription_tier='demo',subscription_status='active',connections_allowed=1,subscription_expires_at=a.expires_at,updated_at=clock_timestamp() where id=a.owner_id;
 insert into ks_trial_fixture_private.outbox(attempt_id,owner_id,recipient,payload) values(a.attempt_id,a.owner_id,i->>'email',jsonb_build_object('kind','trial_ready','subject','Your Kristal Streams trial is ready','text','Sign in to your Kristal Streams dashboard for your streaming login and device setup instructions.','expiresAt',a.expires_at));
 update ks_trial_fixture_private.attempts set state='credentials_ready',crm_id=customer where attempt_id=a.attempt_id;
 delete from public.ks_trial_self_service_reseller_slots where attempt_id=a.attempt_id;
 if not found then raise exception 'trial_reservation_missing';end if;
 return true;
end$$;
create function ks_trial_fixture_private.read_login(i jsonb,p_attempt uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select ks_trial_fixture_private.as_json(a) from ks_trial_fixture_private.attempts a join public.iptv_customers c on c.id=a.crm_id join public.ks_crm_portal_links k on k.customer_id=c.id join public.profiles p on p.id=a.owner_id join public.ks_trial_requests t on t.id=a.attempt_id
 where a.attempt_id=p_attempt and ks_trial_fixture_private.bound(a,i) and a.state='credentials_ready' and a.expires_at>statement_timestamp() and c.external_id=a.line_id::bigint and c.account_status='active' and c.trial and c.connections_allowed=1 and c.expiration_at=a.expires_at and c.source='roomba_live_self_service_trial' and encode(sha256(convert_to(c.username,'UTF8')),'hex')=a.username_hash and k.user_id=a.owner_id and k.email_at_link=i->>'email' and k.confirmed_at_link=a.confirmed_at and k.external_id=c.external_id and p.subscription_status='active' and p.subscription_tier='demo' and p.subscription_expires_at=a.expires_at and t.activated and t.livemode and t.user_id=a.owner_id and t.expires_at=a.expires_at
$$;
-- The existing checkout reservation routines do not take the same profile lock
-- before inserting requests. Trial and checkout creation need a per-owner fence.
-- Do not block paid receipt recording; a legitimately settled receipt must be
-- recorded and sent for reconciliation rather than lost.
create function ks_trial_fixture_private.guard_checkout_owner() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.livemode is true then
  perform 1 from public.profiles where id=new.user_id for update;
  if exists(select 1 from ks_trial_fixture_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required')) then raise exception 'trial_in_progress_checkout_requires_review';end if;
 end if;
 return new;
end$$;
create trigger ks_trial_fixture_guard_checkout_owner before insert or update on public.ks_live_checkout_requests for each row execute function ks_trial_fixture_private.guard_checkout_owner();
create trigger ks_trial_fixture_guard_checkout_owner before insert or update on public.ks_checkout_requests for each row execute function ks_trial_fixture_private.guard_checkout_owner();
revoke all on all functions in schema ks_trial_fixture_private from public,anon,authenticated;
grant execute on all functions in schema ks_trial_fixture_private to service_role;
