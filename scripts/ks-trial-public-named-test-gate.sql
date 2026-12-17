-- Candidate: locked by default. The only non-locked configuration names ONE
-- verified owner, exact email binding, exact confirmation time and short window.
-- This migration cannot open general registration or submit a provider request.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from ks_trial_execution_private.public_control where singleton and not enabled and not email_enabled and starts_at is null and ends_at is null and actor is null and reseller_id is null)
 or exists(select 1 from ks_trial_execution_private.public_admissions)
 then raise exception 'named_test_requires_unused_locked_public_gate';end if;
end$$;
alter table ks_trial_execution_private.public_control
 add column test_owner uuid,
 add column test_email_key text check(test_email_key ~ '^[a-f0-9]{64}$'),
 add column test_confirmed_at timestamptz;
-- Replace the full lock only with a named-test-capable invariant. There is no
-- unselected/public activation state. Existing pilot remains independent.
alter table ks_trial_execution_private.public_control
 drop constraint ks_trial_public_foundation_locked,
 add constraint ks_trial_named_test_only check((
  (not enabled and not email_enabled and starts_at is null and ends_at is null and actor is null and reseller_id is null
   and test_owner is null and test_email_key is null and test_confirmed_at is null)
  or (test_owner is not null and test_email_key is not null and test_confirmed_at is not null
   and actor is not null and actor<>test_owner and reseller_id is not null
   and starts_at is not null and ends_at is not null and ends_at>starts_at
   and ends_at<=starts_at+interval '30 minutes'
   and (not enabled or email_enabled))
 ) is true);
create function ks_trial_execution_private.named_test_email_key(v text)
returns text language sql immutable strict security invoker set search_path='' as $$
 select encode(sha256(convert_to('ks-named-test-email-v1:'||lower(btrim(v)),'UTF8')),'hex')
$$;
create function ks_trial_execution_private.named_test_window_open()
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.public_control c
 join auth.users a on a.id=c.actor
 join auth.users u on u.id=c.test_owner
 where c.singleton and c.enabled and c.email_enabled
 and c.starts_at<=statement_timestamp() and c.ends_at>statement_timestamp()
 and c.ends_at<=c.starts_at+interval '30 minutes'
 and a.email_confirmed_at is not null and not a.is_anonymous and a.deleted_at is null
 and (a.banned_until is null or a.banned_until<=statement_timestamp())
 and u.email_confirmed_at=c.test_confirmed_at and not u.is_anonymous and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=statement_timestamp())
 and ks_trial_execution_private.named_test_email_key(u.email)=c.test_email_key
 and c.actor<>u.id and c.reseller_id is not null and ks_trial_execution_private.guards_ready()
 and not exists(select 1 from ks_trial_execution_private.control p where p.enabled and p.pilot_until>statement_timestamp())
 -- Once a genuine reservation exists, even changing the selected test owner
 -- cannot turn this migration into a series of unrelated customer trials.
 and not exists(select 1 from ks_trial_execution_private.public_admissions n where n.reserved_at is not null and n.owner_id<>u.id))
$$;
create or replace function ks_trial_execution_private.public_trial_window_open(i jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select ks_trial_execution_private.named_test_window_open()
 and exists(select 1 from ks_trial_execution_private.public_control c
 where c.singleton and c.test_owner=(i->>'ownerId')::uuid
 and c.test_email_key=ks_trial_execution_private.named_test_email_key(i->>'email')
 and c.test_confirmed_at=(i->>'confirmedAt')::timestamptz)
$$;
-- Public worker receives only non-sensitive readiness flags.
create or replace function ks_trial_execution_gateway.public_readiness()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c ks_trial_execution_private.public_control%rowtype;
begin
 if session_user<>'ks_trial_execution_worker' then raise exception 'trial_worker_required' using errcode='42501';end if;
 select * into c from ks_trial_execution_private.public_control where singleton;
 return jsonb_build_object('controlPresent',c.singleton is true,'guardInstalled',ks_trial_execution_private.guards_ready(),'activationEnabled',ks_trial_execution_private.named_test_window_open(),'emailEnabled',coalesce(c.email_enabled,false));
end$$;
-- Only the selected test owner is fenced while its window is open; ordinary
-- paid customers remain on the existing checkout path.
create or replace function ks_trial_execution_private.guard_checkout_owner()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.livemode is true and (exists(select 1 from ks_trial_execution_private.control where singleton and enabled and pilot_owner=new.user_id)
 or exists(select 1 from ks_trial_execution_private.public_control where singleton and enabled and test_owner=new.user_id and starts_at<=statement_timestamp() and ends_at>statement_timestamp())
 or exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required'))) then
  perform 1 from public.profiles where id=new.user_id for update;
  if exists(select 1 from ks_trial_execution_private.attempts where owner_id=new.user_id and state in ('dispatching','provider_verified','reconciliation_required')) then raise exception 'trial_in_progress_checkout_requires_review';end if;
 end if;
 return new;
end$$;
revoke all on function ks_trial_execution_private.named_test_email_key(text),ks_trial_execution_private.named_test_window_open() from public,anon,authenticated,service_role,ks_trial_execution_worker;
revoke all on function ks_trial_execution_gateway.public_readiness() from public,anon,authenticated,service_role,ks_trial_execution_worker;
grant execute on function ks_trial_execution_gateway.public_readiness() to ks_trial_execution_worker;
commit;
