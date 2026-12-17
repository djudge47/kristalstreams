-- Restricted live gateway. The foundation's immutable activation lock remains.
-- Do not use this migration to enable a pilot or grant a login to the worker.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
alter table ks_trial_execution_private.attempts add column dispatch_authorized_at timestamptz;
alter table ks_trial_execution_private.attempts add constraint ks_trial_dispatch_receipt_required check(state not in ('provider_verified','credentials_ready') or dispatch_authorized_at is not null);
create function ks_trial_execution_private.guards_ready() returns boolean language sql stable security invoker set search_path='' as $$
 select count(*)=12 from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid=t.tgrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal and t.tgenabled in ('O','A') and (
 (t.tgname='ks_trial_reseller_fence' and c.relname in ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots','ks_live_reseller_dispatches','ks_roomba_trial_attempts')) or
 (t.tgname='ks_trial_checkout_owner_fence' and c.relname in ('ks_live_checkout_requests','ks_checkout_requests')) or
 (t.tgname in ('ks_trial_slot_insert_guard','trial_reservation_delete_guard') and c.relname='ks_trial_self_service_reseller_slots'))
$$;
create function ks_trial_execution_private.pilot_open(i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.control c where c.singleton and c.enabled and c.guard_revision='trial-gateway-v1' and c.pilot_owner=(i->>'ownerId')::uuid and c.pilot_until>statement_timestamp() and c.actor is not null and c.actor<>c.pilot_owner and c.reseller_id is not null and ks_trial_execution_private.guards_ready())
$$;
create function ks_trial_execution_private.confirmed(i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from auth.users u join public.profiles p on p.id=u.id join auth.sessions z on z.user_id=u.id and z.id=(i->>'sessionId')::uuid where (z.not_after is null or z.not_after>statement_timestamp()) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.id=(i->>'ownerId')::uuid and u.is_anonymous=false and u.email_confirmed_at is not null and u.email_confirmed_at=(i->>'confirmedAt')::timestamptz and u.email_confirmed_at<=statement_timestamp() and lower(btrim(u.email))=i->>'email' and lower(btrim(p.email))=i->>'email' and i->>'emailHash'~'^[a-f0-9]{64}$')
$$;
create function ks_trial_execution_private.eligible(i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select ks_trial_execution_private.confirmed(i) and exists(select 1 from public.profiles p where p.id=(i->>'ownerId')::uuid and p.subscription_status='inactive' and p.subscription_tier is distinct from 'demo' and p.active_connections=0 and p.subscription_expires_at is null and p.stripe_checkout_session_id is null and p.stripe_payment_intent_id is null)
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
create function ks_trial_execution_private.bound(a ks_trial_execution_private.attempts,i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(a.owner_id=(i->>'ownerId')::uuid and a.email_hash=i->>'emailHash' and a.confirmed_at=(i->>'confirmedAt')::timestamptz and ks_trial_execution_private.confirmed(i),false)
$$;
create function ks_trial_execution_private.as_json(a ks_trial_execution_private.attempts) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('attemptId',a.attempt_id,'ownerId',a.owner_id,'emailHash',a.email_hash,'usernameHash',a.username_hash,'resellerId',a.reseller_id,'bouquetIds',a.bouquet_ids,'balanceBefore',a.balance_before::text,'dispatchAt',(extract(epoch from a.dispatch_at)*1000)::bigint,'loginEnvelope',a.login_envelope,'state',a.state,'lineId',a.line_id,'expiresAt',to_char(a.expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;
create function ks_trial_execution_private.inspect(i jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a ks_trial_execution_private.attempts%rowtype;
begin
 if not ks_trial_execution_private.confirmed(i) then return jsonb_build_object('state','ineligible');end if;
 select * into a from ks_trial_execution_private.attempts where owner_id=(i->>'ownerId')::uuid;
 if found then if not ks_trial_execution_private.bound(a,i) then return jsonb_build_object('state','ineligible');end if; if a.state='credentials_ready' and a.expires_at>clock_timestamp() and ks_trial_execution_private.read_login(i,a.attempt_id) is null then return jsonb_build_object('state','ineligible');end if;return jsonb_build_object('state','existing','attempt',ks_trial_execution_private.as_json(a));end if;
 if exists(select 1 from ks_trial_execution_private.attempts where email_hash=i->>'emailHash') or not ks_trial_execution_private.eligible(i) then return jsonb_build_object('state','ineligible');end if;
 return jsonb_build_object('state','eligible');
end$$;
create function ks_trial_execution_private.claim(v jsonb,i jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
declare ctl ks_trial_execution_private.control%rowtype; started timestamptz; b integer[];
begin
 if current_setting('transaction_isolation')<>'read committed'  then return false;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-self-service-trial-daily/v1',0)) then return false;end if;
 perform 1 from public.profiles where id=(i->>'ownerId')::uuid for update;
 select * into ctl from ks_trial_execution_private.control where singleton;
 if not ks_trial_execution_private.pilot_open(i) or not ctl.enabled or ctl.actor is null or ctl.reseller_id is distinct from v->>'resellerId' or not exists(select 1 from auth.users where id=ctl.actor and is_anonymous=false and email_confirmed_at is not null) then return false;end if;
 if not ks_trial_execution_private.eligible(i) or v->>'ownerId' is distinct from i->>'ownerId' or v->>'emailHash' is distinct from i->>'emailHash' then return false;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||ctl.reseller_id,0)) then return false;end if;
 if exists(select 1 from public.ks_roomba_trial_attempts where reseller_id=ctl.reseller_id and state in ('submitting','unknown')) then return false;end if;
 if (select count(*) from ks_trial_execution_private.attempts where created_at>=(date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC'))>=ctl.daily_limit then return false;end if;
 started:=to_timestamp((v->>'dispatchAt')::numeric/1000);
 if started<clock_timestamp()-interval '30 seconds' or started>clock_timestamp()+interval '1 second' or v->>'packageId' is distinct from '1' or v->>'connections' is distinct from '1' or v->>'hours' is distinct from '36' or v->>'creditCostUnits' is distinct from '0' then return false;end if;
 select array_agg(x::integer order by x::integer) into b from jsonb_array_elements_text(v->'bouquetIds') x;
 if cardinality(b)<1 or cardinality(b)>2000 or b[1]<1 or cardinality(b)<>(select count(distinct k) from unnest(b) k) then return false;end if;
 begin
 insert into ks_trial_execution_private.attempts(attempt_id,owner_id,email_hash,confirmed_at,username_hash,reseller_id,bouquet_ids,balance_before,login_envelope,dispatch_at) values((v->>'attemptId')::uuid,(i->>'ownerId')::uuid,i->>'emailHash',(i->>'confirmedAt')::timestamptz,v->>'usernameHash',ctl.reseller_id,b,(v->>'balanceBefore')::bigint,v->'loginEnvelope',started);
 insert into public.ks_trial_self_service_reseller_slots(reseller_id,attempt_id) values(ctl.reseller_id,(v->>'attemptId')::uuid);
 exception when unique_violation then return false;when raise_exception then if sqlerrm in ('reseller_reservation_busy','reseller_reserved_for_other_work') then return false;else raise;end if;end;
 return true;
end$$;
create function ks_trial_execution_private.dispatch_ok(p_attempt uuid,i jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.attempts a join public.ks_trial_self_service_reseller_slots s using(attempt_id,reseller_id) join ks_trial_execution_private.control c on c.singleton and c.reseller_id=a.reseller_id where a.attempt_id=p_attempt and a.state='dispatching' and c.enabled and ks_trial_execution_private.pilot_open(i) and a.dispatch_authorized_at is null and a.dispatch_at>=statement_timestamp()-interval '30 seconds' and ks_trial_execution_private.bound(a,i) and ks_trial_execution_private.eligible(i))
$$;
create function ks_trial_execution_private.verified(p_attempt uuid,i jsonb,v jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
declare a ks_trial_execution_private.attempts%rowtype; expiration timestamptz;
begin
 select * into a from ks_trial_execution_private.attempts where attempt_id=p_attempt for update;
 if not found or a.state<>'dispatching' or a.dispatch_authorized_at is null or not ks_trial_execution_private.bound(a,i) or not exists(select 1 from public.ks_trial_self_service_reseller_slots where attempt_id=p_attempt and reseller_id=a.reseller_id) then return false;end if;
 expiration:=(v->>'expiresAt')::timestamptz;
 if v->>'connections' is distinct from '1' or v->>'lineId' !~ '^[1-9][0-9]{0,14}$' or expiration<=clock_timestamp() or abs(extract(epoch from (expiration-a.dispatch_at-interval '36 hours')))>600 then return false;end if;
 update ks_trial_execution_private.attempts set state='provider_verified',line_id=v->>'lineId',expires_at=expiration where attempt_id=p_attempt;
 return true;
end$$;
create function ks_trial_execution_private.uncertain(p_attempt uuid,i jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
begin update ks_trial_execution_private.attempts a set state='reconciliation_required' where a.attempt_id=p_attempt and a.state='dispatching' and a.owner_id=(i->>'ownerId')::uuid and a.email_hash=i->>'emailHash';return found;end$$;
create function ks_trial_execution_private.guard_slot_delete() returns trigger language plpgsql security invoker set search_path='' as $$
begin if not exists(select 1 from ks_trial_execution_private.attempts a join ks_trial_execution_private.outbox o using(attempt_id) where a.attempt_id=old.attempt_id and a.reseller_id=old.reseller_id and a.state='credentials_ready' and a.crm_id is not null) then raise exception 'trial_reservation_remains_locked';end if;return old;end$$;
create trigger trial_reservation_delete_guard before delete on public.ks_trial_self_service_reseller_slots for each row execute function ks_trial_execution_private.guard_slot_delete();
create function ks_trial_execution_private.complete(p_attempt uuid,i jsonb,v jsonb,p_username text) returns boolean language plpgsql security invoker set search_path='' as $$
declare a ks_trial_execution_private.attempts%rowtype; ctl ks_trial_execution_private.control%rowtype; p public.profiles%rowtype; customer uuid;
begin
 select * into p from public.profiles where id=(i->>'ownerId')::uuid for update;
 if not found then return false;end if;
 select * into a from ks_trial_execution_private.attempts where attempt_id=p_attempt for update;
 if not found or a.state<>'provider_verified' or not ks_trial_execution_private.bound(a,i) or not ks_trial_execution_private.eligible(i) or a.expires_at<=clock_timestamp() or a.line_id is distinct from v->>'lineId' or a.expires_at is distinct from (v->>'expiresAt')::timestamptz or v->>'connections' is distinct from '1' or p_username !~ '^kst_[a-f0-9]{24}$' or encode(sha256(convert_to(p_username,'UTF8')),'hex') is distinct from a.username_hash then return false;end if;
 select * into ctl from ks_trial_execution_private.control where singleton;
 if not ks_trial_execution_private.pilot_open(i) or not ctl.enabled or ctl.actor is null or ctl.reseller_id is distinct from a.reseller_id or not exists(select 1 from auth.users where id=ctl.actor and is_anonymous=false and email_confirmed_at is not null) then return false;end if;
 perform 1 from public.ks_trial_self_service_reseller_slots where attempt_id=p_attempt and reseller_id=a.reseller_id;
 if not found then return false;end if;
 -- Match the production paid completion order (profile -> attempt -> CRM).
 lock table public.iptv_customers in share row exclusive mode;
 if not ks_trial_execution_private.eligible(i) or exists(select 1 from public.iptv_customers where external_id=a.line_id::bigint or username=p_username or lower(btrim(email))=i->>'email') then return false;end if;
 insert into public.iptv_customers(external_id,username,customer_name,email,package_name,trial,connections_allowed,expiration_at,monthly_price,payment_status,account_status,source) values(a.line_id::bigint,p_username,p.full_name,i->>'email','Trial · 36 hours',true,1,a.expires_at,0,'trial','active','roomba_live_self_service_trial') returning id into customer;
 insert into public.ks_crm_portal_links(customer_id,user_id,email_at_link,confirmed_at_link,external_id,linked_by) values(customer,a.owner_id,i->>'email',a.confirmed_at,a.line_id::bigint,ctl.actor);
 insert into public.ks_trial_requests(id,user_id,livemode,customer_email,full_name,expires_at,activated) values(a.attempt_id,a.owner_id,true,i->>'email',p.full_name,a.expires_at,true);
 insert into public.iptv_customer_activity(customer_id,activity_type,title,details) values(customer,'roomba_self_service_trial','Verified 36-hour trial','Provider line verified; streaming password remains encrypted.');
 update public.profiles set subscription_tier='demo',subscription_status='active',connections_allowed=1,subscription_expires_at=a.expires_at,updated_at=clock_timestamp() where id=a.owner_id;
 insert into ks_trial_execution_private.outbox(attempt_id,owner_id,recipient,expires_at) values(a.attempt_id,a.owner_id,i->>'email',a.expires_at);
 update ks_trial_execution_private.attempts set state='credentials_ready',crm_id=customer where attempt_id=a.attempt_id;
 delete from public.ks_trial_self_service_reseller_slots where attempt_id=a.attempt_id;
 if not found then raise exception 'trial_reservation_missing';end if;
 return true;
end$$;
create function ks_trial_execution_private.read_login(i jsonb,p_attempt uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select ks_trial_execution_private.as_json(a) from ks_trial_execution_private.attempts a join public.iptv_customers c on c.id=a.crm_id join public.ks_crm_portal_links k on k.customer_id=c.id join public.profiles p on p.id=a.owner_id join public.ks_trial_requests t on t.id=a.attempt_id
 where a.attempt_id=p_attempt and ks_trial_execution_private.bound(a,i) and a.state='credentials_ready' and a.expires_at>statement_timestamp() and c.external_id=a.line_id::bigint and c.account_status='active' and c.trial and c.connections_allowed=1 and c.expiration_at=a.expires_at and c.source='roomba_live_self_service_trial' and encode(sha256(convert_to(c.username,'UTF8')),'hex')=a.username_hash and k.user_id=a.owner_id and k.email_at_link=i->>'email' and k.confirmed_at_link=a.confirmed_at and k.external_id=c.external_id and p.subscription_status='active' and p.subscription_tier='demo' and p.subscription_expires_at=a.expires_at and t.activated and t.livemode and t.user_id=a.owner_id and t.expires_at=a.expires_at
$$;
CREATE FUNCTION ks_trial_execution_private.guard_trial_slot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_table_schema<>'public' or tg_table_name<>'ks_trial_self_service_reseller_slots' then raise exception 'unsupported_reseller_reservation_table'; end if;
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
 or (tg_table_name<>'ks_live_reseller_dispatches' and exists(select 1 from public.ks_live_reseller_dispatches where reseller_id=new.reseller_id)) or (tg_table_name<>'ks_trial_self_service_reseller_slots' and exists(select 1 from public.ks_trial_self_service_reseller_slots where reseller_id=new.reseller_id)) or exists(select 1 from public.ks_roomba_trial_attempts where reseller_id=new.reseller_id and state in ('submitting','unknown')) then raise exception 'reseller_reserved_for_other_work'; end if;
 return new;
end; $function$;

-- A one-use dispatch permit. Only a freshly committed claim can get one.
create function ks_trial_execution_private.authorize_dispatch(p_attempt uuid,i jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.profiles where id=(i->>'ownerId')::uuid for update;
 perform 1 from ks_trial_execution_private.attempts where attempt_id=p_attempt for update;
 if not ks_trial_execution_private.dispatch_ok(p_attempt,i) then return false;end if;
 update ks_trial_execution_private.attempts set dispatch_authorized_at=clock_timestamp() where attempt_id=p_attempt and dispatch_authorized_at is null;
 return found;
end$$;
-- An additional trigger, not a replacement for the existing paid reservation
-- guard. Takes the same advisory lock; legacy trial claims also participate.
create function ks_trial_execution_private.guard_existing_reseller() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_schema<>'public' then raise exception 'unexpected_trial_fence_table';end if;
 if tg_table_name='ks_roomba_trial_attempts' then
  if new.state not in ('submitting','unknown') then return new;end if;
 elsif tg_table_name not in ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots','ks_live_reseller_dispatches') then raise exception 'unexpected_trial_fence_table';
 end if;
 if new.reseller_id is null or new.reseller_id !~ '^[1-9][0-9]{0,14}$' then raise exception 'canonical_reseller_reservation_required';end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'reseller_reservation_requires_read_committed';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0)) then raise exception 'reseller_reservation_busy';end if;
 if exists(select 1 from public.ks_trial_self_service_reseller_slots where reseller_id=new.reseller_id) then raise exception 'reseller_reserved_for_other_work';end if;
 return new;
end$$;
do $$declare t text;begin
 foreach t in array array['ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots','ks_live_reseller_dispatches'] loop
 execute format('create trigger ks_trial_reseller_fence before insert on public.%I for each row execute function ks_trial_execution_private.guard_existing_reseller()',t);end loop;
end$$;
create trigger ks_trial_reseller_fence before insert or update on public.ks_roomba_trial_attempts for each row execute function ks_trial_execution_private.guard_existing_reseller();
create trigger ks_trial_slot_insert_guard before insert or update on public.ks_trial_self_service_reseller_slots for each row execute function ks_trial_execution_private.guard_trial_slot();
-- Only the selected pilot or an unresolved attempt uses the profile fence.
-- Ordinary paid customers and receipt recording remain on existing paths.
create function ks_trial_execution_private.guard_checkout_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.livemode is true and (exists(select 1 from ks_trial_execution_private.control where singleton and enabled and pilot_owner=new.user_id) or exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required'))) then
  perform 1 from public.profiles where id=new.user_id for update;
  if exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required')) then raise exception 'trial_in_progress_checkout_requires_review';end if;
 end if;
 return new;
end$$;
create trigger ks_trial_checkout_owner_fence before insert or update on public.ks_live_checkout_requests for each row execute function ks_trial_execution_private.guard_checkout_owner();
create trigger ks_trial_checkout_owner_fence before insert or update on public.ks_checkout_requests for each row execute function ks_trial_execution_private.guard_checkout_owner();
-- Frozen, owner-bound notification; record a stable first-send time and
-- provider receipt. Receipt indicates acceptance, not inbox delivery.
create function ks_trial_execution_private.prepare_email(p_attempt uuid,i jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o ks_trial_execution_private.outbox%rowtype;
begin
 if not exists(select 1 from ks_trial_execution_private.control where singleton and email_enabled and pilot_owner=(i->>'ownerId')::uuid) or ks_trial_execution_private.read_login(i,p_attempt) is null then return null;end if;
 select * into o from ks_trial_execution_private.outbox where attempt_id=p_attempt and owner_id=(i->>'ownerId')::uuid and recipient=i->>'email' for update;
 if not found or o.sent_at is not null or o.expires_at<=clock_timestamp() or (o.first_attempt_at is not null and o.first_attempt_at<=clock_timestamp()-interval '23 hours') then return null;end if;
 if o.first_attempt_at is null then update ks_trial_execution_private.outbox set first_attempt_at=clock_timestamp() where attempt_id=p_attempt returning * into o;end if;
 return jsonb_build_object('state','prepared','attemptId',p_attempt,'recipient',o.recipient,'expiresAt',o.expires_at,'firstAttemptAt',o.first_attempt_at);
end$$;
create function ks_trial_execution_private.finish_email(p_attempt uuid,i jsonb,p_message uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare o ks_trial_execution_private.outbox%rowtype;
begin
 if not ks_trial_execution_private.confirmed(i) or p_message is null then return false;end if;
 select * into o from ks_trial_execution_private.outbox where attempt_id=p_attempt and owner_id=(i->>'ownerId')::uuid and recipient=i->>'email' for update;
 if not found or o.first_attempt_at is null then return false;end if;
 if o.sent_at is not null then return o.provider_message_id=p_message;end if;
 update ks_trial_execution_private.outbox set sent_at=clock_timestamp(),provider_message_id=p_message where attempt_id=p_attempt;
 return true;
end$$;
-- Only the dedicated direct Postgres worker can call this fixed operation set.
-- It has no direct table access and no access to private routines.
create function ks_trial_execution_gateway.invoke(op text,i jsonb,p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 if not ks_trial_execution_private.confirmed(i) then return jsonb_build_object('state','ineligible');end if;
 if op not in ('inspect','read_login','prepare_email','finish_email','uncertain','verified','complete') and not ks_trial_execution_private.pilot_open(i) then return 'false'::jsonb;end if;
 if op='inspect' then
  if not ks_trial_execution_private.pilot_open(i) and not exists(select 1 from ks_trial_execution_private.attempts where owner_id=(i->>'ownerId')::uuid) then return jsonb_build_object('state','ineligible');end if;
  return ks_trial_execution_private.inspect(i);
 elsif op='claim' then return to_jsonb(ks_trial_execution_private.claim(p,i));end if;
 a:=(p->>'attemptId')::uuid;
 case op
 when 'dispatch_ok' then return to_jsonb(ks_trial_execution_private.dispatch_ok(a,i));
 when 'authorize_dispatch' then return to_jsonb(ks_trial_execution_private.authorize_dispatch(a,i));
 when 'verified' then return to_jsonb(ks_trial_execution_private.verified(a,i,p->'verification'));
 when 'uncertain' then return to_jsonb(ks_trial_execution_private.uncertain(a,i));
 when 'complete' then return to_jsonb(ks_trial_execution_private.complete(a,i,p->'verification',p->>'username'));
 when 'read_login' then return ks_trial_execution_private.read_login(i,a);
 when 'prepare_email' then return ks_trial_execution_private.prepare_email(a,i);
 when 'finish_email' then return to_jsonb(ks_trial_execution_private.finish_email(a,i,(p->>'messageId')::uuid));
 else raise exception 'unknown_trial_operation';
 end case;
end$$;
create or replace function ks_trial_execution_gateway.readiness() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c ks_trial_execution_private.control%rowtype;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 select * into c from ks_trial_execution_private.control where singleton;
 return jsonb_build_object('state',case when c.enabled then 'pilot_only' else 'foundation_locked' end,'activationEnabled',coalesce(c.enabled,false),'emailEnabled',coalesce(c.email_enabled,false),'guardInstalled',ks_trial_execution_private.guards_ready(),'controlPresent',c.singleton is true);
end$$;
revoke all on all functions in schema ks_trial_execution_private from public,anon,authenticated,service_role,ks_trial_execution_worker;
revoke all on all functions in schema ks_trial_execution_gateway from public,anon,authenticated,service_role,ks_trial_execution_worker;
grant execute on function ks_trial_execution_gateway.readiness(),ks_trial_execution_gateway.invoke(text,jsonb,jsonb) to ks_trial_execution_worker;
commit;
