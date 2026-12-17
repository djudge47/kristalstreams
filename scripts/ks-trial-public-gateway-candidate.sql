-- Isolated public trial gateway candidate; the immutable admission lock remains.
-- No runtime route, live activation, provider request or notification is enabled.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

create function ks_trial_execution_private.public_attempt_bound(p_attempt uuid,i jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.attempts a
 join ks_trial_execution_private.public_admissions t using(attempt_id)
 where a.attempt_id=p_attempt and t.owner_id=a.owner_id and t.email_hash=a.email_hash
 and t.confirmed_at=a.confirmed_at and t.mailbox_key=ks_trial_execution_private.trial_mailbox_key(i->>'email')
 and t.username_key is not null and t.reserved_at is not null
 and ks_trial_execution_private.bound(a,i))
$$;
-- Recheck mailbox and named credential before dispatch/completion while
-- excluding only the owner's own durable reservation. All other aliases and
-- competing attempts remain disqualifying.
create function ks_trial_execution_private.public_attempt_eligible(p_attempt uuid,i jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select ks_trial_execution_private.public_attempt_bound(p_attempt,i)
 and ks_trial_execution_private.eligible(i)
 and not exists(select 1 from public.iptv_customers c where ks_trial_execution_private.trial_mailbox_key(c.email)=ks_trial_execution_private.trial_mailbox_key(i->>'email'))
 and not exists(select 1 from public.ks_trial_requests t where t.livemode and ks_trial_execution_private.trial_mailbox_key(t.customer_email)=ks_trial_execution_private.trial_mailbox_key(i->>'email'))
 and not exists(select 1 from ks_trial_execution_private.outbox o where o.attempt_id<>p_attempt and ks_trial_execution_private.trial_mailbox_key(o.recipient)=ks_trial_execution_private.trial_mailbox_key(i->>'email'))
 and not exists(select 1 from ks_trial_execution_private.attempts a left join auth.users u on u.id=a.owner_id
 where a.attempt_id<>p_attempt and (a.owner_id=(i->>'ownerId')::uuid or a.email_hash=i->>'emailHash' or ks_trial_execution_private.trial_mailbox_key(u.email)=ks_trial_execution_private.trial_mailbox_key(i->>'email')))
 and not exists(select 1 from ks_trial_execution_private.public_admissions t where t.reserved_at is not null and t.attempt_id is distinct from p_attempt
 and (t.owner_id=(i->>'ownerId')::uuid or t.mailbox_key=ks_trial_execution_private.trial_mailbox_key(i->>'email')))
 and not exists(select 1 from public.iptv_customers c join ks_trial_execution_private.public_admissions t on t.attempt_id=p_attempt
 where encode(sha256(convert_to('ks-streaming-username/v1:'||lower(btrim(c.username)),'UTF8')),'hex')=t.username_key)
$$;
create function ks_trial_execution_private.public_attempt_json(p_attempt uuid,i jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
 select ks_trial_execution_private.as_json(a)||jsonb_build_object('usernameKey',t.username_key)
 from ks_trial_execution_private.attempts a join ks_trial_execution_private.public_admissions t using(attempt_id)
 where a.attempt_id=p_attempt and ks_trial_execution_private.public_attempt_bound(p_attempt,i)
$$;
create function ks_trial_execution_private.public_read_login(i jsonb,p_attempt uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select case when ks_trial_execution_private.read_login(i,p_attempt) is not null
 then ks_trial_execution_private.public_attempt_json(p_attempt,i) end
$$;
create function ks_trial_execution_private.public_inspect(i jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a ks_trial_execution_private.attempts%rowtype;
begin
 if not ks_trial_execution_private.confirmed(i) then return jsonb_build_object('state','ineligible');end if;
 select * into a from ks_trial_execution_private.attempts where owner_id=(i->>'ownerId')::uuid;
 if found then
  if not ks_trial_execution_private.public_attempt_bound(a.attempt_id,i) or (a.state='credentials_ready' and a.expires_at>clock_timestamp() and ks_trial_execution_private.public_read_login(i,a.attempt_id) is null) then return jsonb_build_object('state','ineligible');end if;
  return jsonb_build_object('state','existing','attempt',ks_trial_execution_private.public_attempt_json(a.attempt_id,i));
 end if;
 if not ks_trial_execution_private.public_trial_identity_eligible(i) then return jsonb_build_object('state','ineligible');end if;
 return jsonb_build_object('state','eligible');
end$$;


create function ks_trial_execution_private.public_claim(v jsonb,i jsonb,p_admission uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare ctl ks_trial_execution_private.public_control%rowtype; started timestamptz; b integer[];
begin
 if current_setting('transaction_isolation')<>'read committed'  then return false;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-self-service-trial-daily/v1',0)) then return false;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-public-trial-admission/v1',0)) then return false;end if;
 perform 1 from public.profiles where id=(i->>'ownerId')::uuid for update;
 select * into ctl from ks_trial_execution_private.public_control where singleton for share;
 if not ks_trial_execution_private.public_trial_window_open(i) or not ctl.enabled or ctl.actor is null or ctl.reseller_id is distinct from v->>'resellerId' or not exists(select 1 from auth.users where id=ctl.actor and is_anonymous=false and email_confirmed_at is not null) then return false;end if;
 if not ks_trial_execution_private.eligible(i) or v->>'ownerId' is distinct from i->>'ownerId' or v->>'emailHash' is distinct from i->>'emailHash' then return false;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||ctl.reseller_id,0)) then return false;end if;
 if exists(select 1 from public.ks_roomba_trial_attempts where reseller_id=ctl.reseller_id and state in ('submitting','unknown')) then return false;end if;

 started:=to_timestamp((v->>'dispatchAt')::numeric/1000);
 if started<clock_timestamp()-interval '30 seconds' or started>clock_timestamp()+interval '1 second' or v->>'packageId' is distinct from '1' or v->>'connections' is distinct from '1' or v->>'hours' is distinct from '36' or v->>'creditCostUnits' is distinct from '0' then return false;end if;
 select array_agg(x::integer order by x::integer) into b from jsonb_array_elements_text(v->'bouquetIds') x;
 if b is null or cardinality(b)<1 or cardinality(b)>2000 or b[1]<1 or cardinality(b)<>(select count(distinct k) from unnest(b) k) then return false;end if;
 begin
 if ks_trial_execution_private.public_trial_reserve_credentials(p_admission,i,v->>'usernameKey',v->>'usernameHash') is not true then return false;end if;
 insert into ks_trial_execution_private.attempts(attempt_id,owner_id,email_hash,confirmed_at,username_hash,reseller_id,bouquet_ids,balance_before,login_envelope,dispatch_at) values((v->>'attemptId')::uuid,(i->>'ownerId')::uuid,i->>'emailHash',(i->>'confirmedAt')::timestamptz,v->>'usernameHash',ctl.reseller_id,b,(v->>'balanceBefore')::bigint,v->'loginEnvelope',started);
 insert into public.ks_trial_self_service_reseller_slots(reseller_id,attempt_id) values(ctl.reseller_id,(v->>'attemptId')::uuid);
 update ks_trial_execution_private.public_admissions set attempt_id=(v->>'attemptId')::uuid where admission_id=p_admission and attempt_id is null;
 if not found then raise exception 'ks_public_attempt_link_missing';end if;
 exception when unique_violation then return false;when raise_exception then if sqlerrm in ('reseller_reservation_busy','reseller_reserved_for_other_work') then return false;else raise;end if;end;
 return true;
end$$;

create function ks_trial_execution_private.public_dispatch_ok(p_attempt uuid,i jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.attempts a join public.ks_trial_self_service_reseller_slots s using(attempt_id,reseller_id)
 join ks_trial_execution_private.public_control c on c.singleton and c.reseller_id=a.reseller_id
 where a.attempt_id=p_attempt and a.state='dispatching' and a.dispatch_authorized_at is null
 and a.dispatch_at>=statement_timestamp()-interval '30 seconds'
 and ks_trial_execution_private.public_trial_window_open(i)
 and ks_trial_execution_private.public_attempt_eligible(p_attempt,i))
$$;


create function ks_trial_execution_private.public_authorize_dispatch(p_attempt uuid,i jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.profiles where id=(i->>'ownerId')::uuid for update;
 perform 1 from ks_trial_execution_private.attempts where attempt_id=p_attempt for update;
 lock table public.iptv_customers in share row exclusive mode;
 if not ks_trial_execution_private.public_dispatch_ok(p_attempt,i) then return false;end if;
 update ks_trial_execution_private.attempts set dispatch_authorized_at=clock_timestamp() where attempt_id=p_attempt and dispatch_authorized_at is null;
 return found;
end$$;

create function ks_trial_execution_private.public_complete(p_attempt uuid,i jsonb,v jsonb,p_username text) returns boolean language plpgsql security invoker set search_path='' as $$
declare a ks_trial_execution_private.attempts%rowtype; ctl ks_trial_execution_private.public_control%rowtype; p public.profiles%rowtype; customer uuid;
begin
 select * into p from public.profiles where id=(i->>'ownerId')::uuid for update;
 if not found then return false;end if;
 select * into a from ks_trial_execution_private.attempts where attempt_id=p_attempt for update;
 if not found or a.state<>'provider_verified' or not ks_trial_execution_private.bound(a,i) or not ks_trial_execution_private.public_attempt_eligible(p_attempt,i) or a.expires_at<=clock_timestamp() or a.line_id is distinct from v->>'lineId' or a.expires_at is distinct from (v->>'expiresAt')::timestamptz or v->>'connections' is distinct from '1' or p_username is null or not (p_username ~ '^kst_[a-f0-9]{24}$' or (p_username ~ '^[A-Za-z0-9][A-Za-z0-9_]{7,31}$' and lower(p_username) not like 'kst\_%' escape '\')) or not exists(select 1 from ks_trial_execution_private.public_admissions t where t.attempt_id=p_attempt and t.username_key=encode(sha256(convert_to('ks-streaming-username/v1:'||lower(p_username),'UTF8')),'hex')) or encode(sha256(convert_to(p_username,'UTF8')),'hex') is distinct from a.username_hash then return false;end if;
 select * into ctl from ks_trial_execution_private.public_control where singleton for share;
 if not ks_trial_execution_private.public_trial_window_open(i) or not ctl.enabled or ctl.actor is null or ctl.reseller_id is distinct from a.reseller_id or not exists(select 1 from auth.users where id=ctl.actor and is_anonymous=false and email_confirmed_at is not null) then return false;end if;
 perform 1 from public.ks_trial_self_service_reseller_slots where attempt_id=p_attempt and reseller_id=a.reseller_id;
 if not found then return false;end if;
 -- Match the production paid completion order (profile -> attempt -> CRM).
 lock table public.iptv_customers in share row exclusive mode;
 if not ks_trial_execution_private.public_attempt_eligible(p_attempt,i) or exists(select 1 from public.iptv_customers where external_id=a.line_id::bigint or lower(btrim(username))=lower(p_username) or lower(btrim(email))=i->>'email') then return false;end if;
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

create function ks_trial_execution_private.public_prepare_email(p_attempt uuid,i jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o ks_trial_execution_private.outbox%rowtype;
begin
 if not exists(select 1 from ks_trial_execution_private.public_control where singleton and email_enabled) or ks_trial_execution_private.public_read_login(i,p_attempt) is null then return null;end if;
 select * into o from ks_trial_execution_private.outbox where attempt_id=p_attempt and owner_id=(i->>'ownerId')::uuid and recipient=i->>'email' for update;
 if not found or o.sent_at is not null or o.expires_at<=clock_timestamp() or (o.first_attempt_at is not null and o.first_attempt_at<=clock_timestamp()-interval '23 hours') then return null;end if;
 if o.first_attempt_at is null then update ks_trial_execution_private.outbox set first_attempt_at=clock_timestamp() where attempt_id=p_attempt returning * into o;end if;
 return jsonb_build_object('state','prepared','attemptId',p_attempt,'recipient',o.recipient,'expiresAt',o.expires_at,'firstAttemptAt',o.first_attempt_at);
end$$;

create or replace function ks_trial_execution_private.guard_checkout_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.livemode is true and (exists(select 1 from ks_trial_execution_private.control where singleton and enabled and pilot_owner=new.user_id) or exists(select 1 from ks_trial_execution_private.public_control where singleton and enabled and starts_at<=statement_timestamp() and ends_at>statement_timestamp()) or exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required'))) then
  perform 1 from public.profiles where id=new.user_id for update;
  if exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required')) then raise exception 'trial_in_progress_checkout_requires_review';end if;
 end if;
 return new;
end$$;

create or replace function ks_trial_execution_gateway.invoke(op text,i jsonb,p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 if not ks_trial_execution_private.confirmed(i) then return jsonb_build_object('state','ineligible');end if;
 if op not in ('inspect','read_login','prepare_email','finish_email','uncertain','verified','complete') and not ks_trial_execution_private.pilot_open(i) then return 'false'::jsonb;end if;
 if op='inspect' then
  if exists(select 1 from ks_trial_execution_private.public_admissions t where t.owner_id=(i->>'ownerId')::uuid and t.attempt_id is not null) then return jsonb_build_object('state','ineligible');end if;
  if not ks_trial_execution_private.pilot_open(i) and not exists(select 1 from ks_trial_execution_private.attempts where owner_id=(i->>'ownerId')::uuid) then return jsonb_build_object('state','ineligible');end if;
  return ks_trial_execution_private.inspect(i);
 elsif op='claim' then return to_jsonb(ks_trial_execution_private.claim(p,i));end if;
 a:=(p->>'attemptId')::uuid;
 if exists(select 1 from ks_trial_execution_private.public_admissions where attempt_id=a) then return 'false'::jsonb;end if;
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


-- Fixed operation set; only the already restricted direct worker may invoke it.
create function ks_trial_execution_gateway.public_invoke(op text,i jsonb,p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 if not ks_trial_execution_private.confirmed(i) then return jsonb_build_object('state','ineligible');end if;
 case op
 when 'inspect' then return ks_trial_execution_private.public_inspect(i);
 when 'admit' then return to_jsonb(ks_trial_execution_private.public_trial_admit(i));
 when 'claim' then return to_jsonb(ks_trial_execution_private.public_claim(p->'attempt',i,(p->>'admissionId')::uuid));
 else null;
 end case;
 a:=(p->>'attemptId')::uuid;
 if not ks_trial_execution_private.public_attempt_bound(a,i) then return 'false'::jsonb;end if;
 case op
 when 'dispatch_ok' then return to_jsonb(ks_trial_execution_private.public_dispatch_ok(a,i));
 when 'authorize_dispatch' then return to_jsonb(ks_trial_execution_private.public_authorize_dispatch(a,i));
 when 'verified' then return to_jsonb(ks_trial_execution_private.verified(a,i,p->'verification'));
 when 'uncertain' then return to_jsonb(ks_trial_execution_private.uncertain(a,i));
 when 'complete' then return to_jsonb(ks_trial_execution_private.public_complete(a,i,p->'verification',p->>'username'));
 when 'read_login' then return ks_trial_execution_private.public_read_login(i,a);
 when 'notification_status' then return (select to_jsonb(case when o.sent_at is not null then 'accepted' else 'pending' end) from ks_trial_execution_private.outbox o where o.attempt_id=a and o.owner_id=(i->>'ownerId')::uuid and o.recipient=i->>'email' and ks_trial_execution_private.public_read_login(i,a) is not null);
 when 'prepare_email' then return ks_trial_execution_private.public_prepare_email(a,i);
 when 'finish_email' then return to_jsonb(ks_trial_execution_private.finish_email(a,i,(p->>'messageId')::uuid));
 else raise exception 'unknown_trial_operation';
 end case;
end$$;
revoke all on all functions in schema ks_trial_execution_private from public,anon,authenticated,service_role,ks_trial_execution_worker;
revoke all on function ks_trial_execution_gateway.public_invoke(text,jsonb,jsonb) from public,anon,authenticated,service_role,ks_trial_execution_worker;
grant execute on function ks_trial_execution_gateway.public_invoke(text,jsonb,jsonb) to ks_trial_execution_worker;
-- Readiness reports no customer records or account identifiers.
create function ks_trial_execution_gateway.public_readiness() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c ks_trial_execution_private.public_control%rowtype; opened boolean;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 select * into c from ks_trial_execution_private.public_control where singleton;
 -- No customer is authorized by readiness. Actual per-account operations
 -- still verify session, identity, window, reservations and provider fences.
 opened:=coalesce(ks_trial_execution_private.public_trial_window_open(jsonb_build_object('ownerId','00000000-0000-0000-0000-000000000000')),false);
 return jsonb_build_object('controlPresent',c.singleton is true,'guardInstalled',ks_trial_execution_private.guards_ready(),'activationEnabled',opened,'emailEnabled',coalesce(c.email_enabled,false));
end$$;
revoke all on function ks_trial_execution_gateway.public_readiness() from public,anon,authenticated,service_role,ks_trial_execution_worker;
grant execute on function ks_trial_execution_gateway.public_readiness() to ks_trial_execution_worker;
commit;

