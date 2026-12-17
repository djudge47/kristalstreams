-- Public rollout foundation. Installs CLOSED after the successful named test.
-- Only a separate deliberate admin cutover can open a single bounded rollout.
-- Existing verified streaming logins, CRM records, outbox and paid routes stay intact.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
do $$begin
 if not ks_trial_execution_private.guards_ready()
 or not exists(select 1 from ks_trial_execution_private.public_control c
 join ks_trial_execution_private.public_admissions n on n.owner_id=c.test_owner
 join ks_trial_execution_private.attempts a on a.attempt_id=n.attempt_id
 join ks_trial_execution_private.outbox o on o.attempt_id=a.attempt_id
 where c.singleton and not c.enabled and c.email_enabled and c.starts_at is not null and c.ends_at is not null
 and c.actor is not null and c.reseller_id=a.reseller_id and a.state='credentials_ready'
 and n.reserved_at is not null and o.sent_at is not null and o.provider_message_id is not null)
 or (select count(*) from ks_trial_execution_private.public_admissions where reserved_at is not null)<>1
 or exists(select 1 from ks_trial_execution_private.attempts where state in ('dispatching','provider_verified','reconciliation_required'))
 or exists(select 1 from public.ks_trial_self_service_reseller_slots)
 or exists(select 1 from public.ks_roomba_trial_attempts where state in ('submitting','unknown'))
 then raise exception 'public_rollout_requires_completed_closed_named_test';end if;
end$$;
alter table ks_trial_execution_private.public_control
 add column rollout_mode text not null default 'public_prepared',
 add column public_accepting boolean not null default false,
 add column prepared_at timestamptz not null default statement_timestamp(),
 add column named_test_started_at timestamptz,
 add column named_test_ended_at timestamptz;
update ks_trial_execution_private.public_control set named_test_started_at=starts_at,named_test_ended_at=ends_at where singleton;
alter table ks_trial_execution_private.public_control
 alter column named_test_started_at set not null,
 alter column named_test_ended_at set not null,
 drop constraint ks_trial_named_test_only,
 add constraint ks_trial_public_capped_control check((
  test_owner is not null and test_email_key is not null and test_confirmed_at is not null
  and actor is not null and actor<>test_owner and reseller_id is not null
  and named_test_ended_at>named_test_started_at and named_test_ended_at<=named_test_started_at+interval '30 minutes'
  and starts_at is not null and ends_at is not null and ends_at>starts_at
  and (
   (rollout_mode='public_prepared' and not enabled and not public_accepting and starts_at=named_test_started_at and ends_at=named_test_ended_at)
   or (rollout_mode='public_capped' and starts_at>=prepared_at and ends_at<=starts_at+interval '7 days'
    and (not enabled or email_enabled) and (not public_accepting or (enabled and email_enabled)))
  )
 ) is true);
-- The first rollout has an immutable start, end, administrator and reseller.
-- Pausing admissions is irreversible for this rollout. Draining keeps the
-- existing bound completion path available, but new admissions are stopped.
create function ks_trial_execution_private.guard_public_rollout_transition()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if row(new.prepared_at,new.named_test_started_at,new.named_test_ended_at,new.test_owner,new.test_email_key,new.test_confirmed_at,new.actor,new.reseller_id)
 is distinct from row(old.prepared_at,old.named_test_started_at,old.named_test_ended_at,old.test_owner,old.test_email_key,old.test_confirmed_at,old.actor,old.reseller_id)
 then raise exception 'public_rollout_identity_immutable';end if;
 if old.rollout_mode='public_prepared' then
  if new.rollout_mode='public_capped' then
   if not new.enabled or not new.public_accepting or not new.email_enabled
   or new.starts_at>statement_timestamp() or new.starts_at<statement_timestamp()-interval '1 minute'
   or new.ends_at<=statement_timestamp()+interval '5 minutes'
   then raise exception 'public_rollout_invalid_cutover';end if;
  elsif new.rollout_mode<>old.rollout_mode then raise exception 'public_rollout_invalid_mode';end if;
 else
  if new.rollout_mode<>old.rollout_mode or new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
  or (not old.public_accepting and new.public_accepting) or (not old.enabled and new.enabled)
  then raise exception 'public_rollout_cannot_restart_or_extend';end if;
 end if;
 return new;
end$$;
create trigger ks_trial_public_rollout_transition before update on ks_trial_execution_private.public_control
for each row execute function ks_trial_execution_private.guard_public_rollout_transition();
create or replace function ks_trial_execution_private.named_test_window_open()
returns boolean language sql stable security invoker set search_path='' as $$ select false $$;
create function ks_trial_execution_private.public_capped_window_open()
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.public_control c join auth.users a on a.id=c.actor
 where c.singleton and c.rollout_mode='public_capped' and c.enabled and c.email_enabled
 and c.starts_at<=statement_timestamp() and c.ends_at>statement_timestamp()
 and c.ends_at<=c.starts_at+interval '7 days'
 and a.email_confirmed_at is not null and not a.is_anonymous and a.deleted_at is null
 and (a.banned_until is null or a.banned_until<=statement_timestamp())
 and c.reseller_id is not null and ks_trial_execution_private.guards_ready()
 and not exists(select 1 from ks_trial_execution_private.control p where p.enabled and p.pilot_until>statement_timestamp()))
$$;
-- A valid bound completion can continue during a drain. Ordinary admission
-- also requires public_accepting and at least five minutes before expiry.
create or replace function ks_trial_execution_private.public_trial_window_open(i jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select ks_trial_execution_private.public_capped_window_open()
 and exists(select 1 from ks_trial_execution_private.public_control c
 where c.singleton and c.actor is distinct from (i->>'ownerId')::uuid)
$$;
create or replace function ks_trial_execution_private.public_trial_identity_eligible(i jsonb)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare key text:=ks_trial_execution_private.trial_mailbox_key(i->>'email');owner uuid:=(i->>'ownerId')::uuid;
begin
 if key is null or ks_trial_execution_private.public_trial_window_open(i) is not true
 or not exists(select 1 from ks_trial_execution_private.public_control c where c.singleton and c.rollout_mode='public_capped' and c.public_accepting and c.ends_at>statement_timestamp()+interval '5 minutes')
 or ks_trial_execution_private.eligible(i) is not true then return false;end if;
 -- Historic paid/trial records and completed pilot: compare mailbox aliases
 -- without altering the email, existing HMAC, or encrypted login binding.
 if exists(select 1 from public.iptv_customers c where ks_trial_execution_private.trial_mailbox_key(c.email)=key)
 or exists(select 1 from public.ks_trial_requests t where t.livemode and ks_trial_execution_private.trial_mailbox_key(t.customer_email)=key)
 or exists(select 1 from ks_trial_execution_private.outbox o where ks_trial_execution_private.trial_mailbox_key(o.recipient)=key)
 or exists(select 1 from ks_trial_execution_private.attempts a left join auth.users u on u.id=a.owner_id
           where a.owner_id=owner or a.email_hash=i->>'emailHash' or ks_trial_execution_private.trial_mailbox_key(u.email)=key)
 or exists(select 1 from ks_trial_execution_private.public_admissions a where a.reserved_at is not null and (a.owner_id=owner or a.mailbox_key=key))
 then return false;end if;
 return true;
end$$;


create or replace function ks_trial_execution_gateway.public_readiness()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c ks_trial_execution_private.public_control%rowtype;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 select * into c from ks_trial_execution_private.public_control where singleton;
 return jsonb_build_object('controlPresent',c.singleton is true,'guardInstalled',ks_trial_execution_private.guards_ready(),'activationEnabled',ks_trial_execution_private.public_capped_window_open(),'emailEnabled',coalesce(c.email_enabled,false));
end$$;
-- During public admission, preserve the profile-first lock shared with paid
-- checkout so neither process can overtake the other's eligibility check.
create or replace function ks_trial_execution_private.guard_checkout_owner()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.livemode is true and (exists(select 1 from ks_trial_execution_private.control where singleton and enabled and pilot_owner=new.user_id)
 or exists(select 1 from ks_trial_execution_private.public_control where singleton and rollout_mode='public_capped' and enabled and starts_at<=statement_timestamp() and ends_at>statement_timestamp())
 or exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required'))) then
  perform 1 from public.profiles where id=new.user_id for update;
  if exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required')) then raise exception 'trial_in_progress_checkout_requires_review';end if;
 end if;
 return new;
end$$;
revoke all on function ks_trial_execution_private.guard_public_rollout_transition(),ks_trial_execution_private.public_capped_window_open(),ks_trial_execution_private.public_trial_identity_eligible(jsonb),ks_trial_execution_private.public_trial_window_open(jsonb),ks_trial_execution_private.named_test_window_open() from public,anon,authenticated,service_role,ks_trial_execution_worker;
revoke all on function ks_trial_execution_gateway.public_readiness() from public,anon,authenticated,service_role,ks_trial_execution_worker;
grant execute on function ks_trial_execution_gateway.public_readiness() to ks_trial_execution_worker;
do $$begin
 if not ks_trial_execution_private.guards_ready() or ks_trial_execution_private.public_capped_window_open() or exists(select 1 from ks_trial_execution_private.public_control where enabled or public_accepting) then
 raise exception 'public_rollout_install_not_locked';end if;
end$$;
commit;
