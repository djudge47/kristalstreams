-- Candidate only. Install after the locked public admission foundation in a
-- disposable fixture. No public route, grants, activation or provider call.
-- The future gateway must couple this reservation with an encrypted attempt
-- and shared reseller slot in ONE transaction; paid provisioning must honor
-- this username fence too. A provider-uncertain name must never auto-release.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
alter table ks_trial_execution_private.public_admissions add column username_key text
 check(username_key is null or (reserved_at is not null and username_key~'^[a-f0-9]{64}$'));
create unique index ks_trial_public_reserved_username on ks_trial_execution_private.public_admissions(username_key) where username_key is not null;
create function ks_trial_execution_private.public_trial_reserve_credentials(p_admission uuid,i jsonb,p_username_key text,p_username_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_username_key is null or p_username_key !~ '^[a-f0-9]{64}$' or p_username_hash is null or p_username_hash !~ '^[a-f0-9]{64}$' then return false;end if;
 -- The trusted worker computes both hashes from the exact validated username.
 -- Never accept either hash from an anonymous browser request.
 begin
  if ks_trial_execution_private.public_trial_reserve(p_admission,i) is not true then return false;end if;
  -- Same profile-first then CRM order as paid/trial completion. The admission
  -- lock serializes trial reservations, the index prevents duplicate keys.
  lock table public.iptv_customers in share row exclusive mode;
  if exists(select 1 from ks_trial_execution_private.public_admissions a where a.username_key=p_username_key)
   or exists(select 1 from ks_trial_execution_private.attempts a where a.username_hash=p_username_hash)
   or exists(select 1 from public.iptv_customers c where encode(sha256(convert_to('ks-streaming-username/v1:'||lower(btrim(c.username)),'UTF8')),'hex')=p_username_key)
  then raise exception 'ks_public_username_unavailable';end if;
  update ks_trial_execution_private.public_admissions a set username_key=p_username_key
   where a.admission_id=p_admission and a.reserved_at is not null and a.username_key is null;
  if not found then raise exception 'ks_public_username_unavailable';end if;
 exception when unique_violation then return false;
 when raise_exception then
  if sqlerrm='ks_public_username_unavailable' then return false;else raise;end if;
 end;
 return true;
end$$;
revoke all on function ks_trial_execution_private.public_trial_reserve_credentials(uuid,jsonb,text,text) from public,anon,authenticated,service_role,ks_trial_execution_worker;
commit;
