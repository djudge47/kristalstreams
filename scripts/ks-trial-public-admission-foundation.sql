-- Candidate for public self-service admission only.
-- DO NOT APPLY TO PRODUCTION UNTIL REVIEWED. No gateway/public endpoint is opened.
-- Existing selected pilot, its credentials, paid routes and twelve fences are untouched.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';

create table ks_trial_execution_private.public_control(
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  email_enabled boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  actor uuid,
  reseller_id text check(reseller_id ~ '^[1-9][0-9]{0,14}$'),
  daily_limit integer not null default 3 check(daily_limit=3),
  daily_admission_limit integer not null default 8 check(daily_admission_limit=8),
  rollout_limit integer not null default 10 check(rollout_limit=10),
  constraint ks_trial_public_foundation_locked
    check((not enabled and not email_enabled and starts_at is null and ends_at is null and actor is null and reseller_id is null) is true)
);
insert into ks_trial_execution_private.public_control(singleton) values (true);
create table ks_trial_execution_private.public_admissions(
  admission_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  mailbox_key text not null check(mailbox_key ~ '^[a-f0-9]{64}$'),
  email_hash text not null check(email_hash ~ '^[a-f0-9]{64}$'),
  confirmed_at timestamptz not null,
  session_id uuid not null,
  issued_at timestamptz not null default clock_timestamp(),
  reserved_at timestamptz,
  attempt_id uuid unique references ks_trial_execution_private.attempts(attempt_id) on delete restrict,
  check(attempt_id is null or reserved_at is not null),
  check(reserved_at is null or (reserved_at>=issued_at and reserved_at<=issued_at+interval '2 minutes'))
);
-- Preserve deduplication even if an account is deleted. An unresolved reservation
-- never auto-reopens. Future integration must reserve + persist the encrypted
-- provider attempt in the SAME transaction before any provider create request.
create unique index ks_trial_public_reserved_owner on ks_trial_execution_private.public_admissions(owner_id) where reserved_at is not null;
create unique index ks_trial_public_reserved_mailbox on ks_trial_execution_private.public_admissions(mailbox_key) where reserved_at is not null;
create index ks_trial_public_admission_time on ks_trial_execution_private.public_admissions(issued_at);
create index ks_trial_public_admission_mailbox on ks_trial_execution_private.public_admissions(mailbox_key,issued_at desc);
create index ks_trial_public_admission_owner on ks_trial_execution_private.public_admissions(owner_id,issued_at desc);
alter table ks_trial_execution_private.public_control enable row level security;
alter table ks_trial_execution_private.public_admissions enable row level security;
revoke all on ks_trial_execution_private.public_control,ks_trial_execution_private.public_admissions from public,anon,authenticated,service_role,ks_trial_execution_worker;

-- Exact verified account identity is NOT rewritten. This separate mailbox key
-- exists only for duplicate trial checks. Gmail dots, +tags and googlemail
-- aliases share a mailbox. Other domains retain their local part unchanged.
create function ks_trial_execution_private.canonical_trial_mailbox(v text)
returns text language plpgsql immutable strict security invoker set search_path='' as $$
declare clean text:=lower(btrim(v)); local_part text; host text;
begin
 if length(clean)>254 or clean !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then return null;end if;
 local_part:=split_part(clean,'@',1);host:=split_part(clean,'@',2);
 if host in ('gmail.com','googlemail.com') then
  local_part:=replace(split_part(local_part,'+',1),'.','');
  host:='gmail.com';
 end if;
 if local_part='' then return null;end if;
 return local_part||'@'||host;
end$$;
create function ks_trial_execution_private.trial_mailbox_key(v text)
returns text language sql immutable strict security invoker set search_path='' as $$
 select encode(sha256(convert_to('ks-trial-mailbox-v1:'||ks_trial_execution_private.canonical_trial_mailbox(v),'UTF8')),'hex')
$$;
create function ks_trial_execution_private.public_trial_window_open(i jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from ks_trial_execution_private.public_control c
 join auth.users a on a.id=c.actor
 where c.singleton and c.enabled and c.email_enabled and c.starts_at<=statement_timestamp()
 and c.ends_at>statement_timestamp() and c.ends_at<=c.starts_at+interval '7 days'
 and c.actor is distinct from (i->>'ownerId')::uuid
 and a.email_confirmed_at is not null and not a.is_anonymous and a.deleted_at is null
 and (a.banned_until is null or a.banned_until<=statement_timestamp())
 and c.reseller_id is not null and ks_trial_execution_private.guards_ready()
 -- Public admission cannot coexist with an open private pilot.
 and not exists(select 1 from ks_trial_execution_private.control p where p.enabled and p.pilot_until>statement_timestamp()))
$$;
create function ks_trial_execution_private.public_trial_identity_eligible(i jsonb)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare key text:=ks_trial_execution_private.trial_mailbox_key(i->>'email');owner uuid:=(i->>'ownerId')::uuid;
begin
 if key is null or ks_trial_execution_private.public_trial_window_open(i) is not true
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

-- Count completed, pending and uncertain provider attempts, plus reserved
-- admissions that do not yet have a counted durable attempt. A linked public
-- attempt counts once. Both pilot and public use the same rolling cap.
create function ks_trial_execution_private.public_trial_budget_used()
returns bigint language sql volatile security invoker set search_path='' as $$
 select (select count(*) from ks_trial_execution_private.attempts where created_at>=clock_timestamp()-interval '24 hours')
 + (select count(*) from ks_trial_execution_private.public_admissions a where a.reserved_at>=clock_timestamp()-interval '24 hours'
    and not exists(select 1 from ks_trial_execution_private.attempts t where t.attempt_id=a.attempt_id and t.created_at>=clock_timestamp()-interval '24 hours'))
$$;

-- PRIVATE-only budgeted admission. This is NOT a provider dispatch permit.
-- To integrate, the authenticated public runtime must call it before provider
-- snapshot reads; caller-supplied mailbox keys or recipient addresses are ignored.
create function ks_trial_execution_private.public_trial_admit(i jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare c ks_trial_execution_private.public_control%rowtype; k text; result uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' or
 not pg_try_advisory_xact_lock(hashtextextended('ks-public-trial-admission/v1',0)) then return null;end if;
 select * into c from ks_trial_execution_private.public_control where singleton for share;
 if ks_trial_execution_private.public_trial_identity_eligible(i) is not true then return null;end if;
 k:=ks_trial_execution_private.trial_mailbox_key(i->>'email');
 if exists(select 1 from ks_trial_execution_private.public_admissions a where (a.owner_id=(i->>'ownerId')::uuid or a.mailbox_key=k) and a.issued_at>clock_timestamp()-interval '10 minutes') then return null;end if;
 if (select count(*) from ks_trial_execution_private.public_admissions where issued_at>=clock_timestamp()-interval '24 hours')>=c.daily_admission_limit
 or ks_trial_execution_private.public_trial_budget_used()>=c.daily_limit
 or (select count(*) from ks_trial_execution_private.public_admissions where reserved_at>=c.starts_at)>=c.rollout_limit
 then return null;end if;
 insert into ks_trial_execution_private.public_admissions(owner_id,mailbox_key,email_hash,confirmed_at,session_id)
 values((i->>'ownerId')::uuid,k,i->>'emailHash',(i->>'confirmedAt')::timestamptz,(i->>'sessionId')::uuid) returning admission_id into result;
 return result;
end$$;

-- One-use reservation. Future gateway integration MUST couple this with
-- the existing durable attempt + reseller fence atomically; this candidate
-- deliberately grants no worker/gateway access and dispatches no provider writes.
create function ks_trial_execution_private.public_trial_reserve(p_admission uuid,i jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c ks_trial_execution_private.public_control%rowtype; a ks_trial_execution_private.public_admissions%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' or
 not pg_try_advisory_xact_lock(hashtextextended('ks-public-trial-admission/v1',0)) then return false;end if;
 select * into c from ks_trial_execution_private.public_control where singleton for share;
 perform 1 from public.profiles where id=(i->>'ownerId')::uuid for update;
 if ks_trial_execution_private.public_trial_identity_eligible(i) is not true then return false;end if;
 select * into a from ks_trial_execution_private.public_admissions where admission_id=p_admission for update;
 if not found or a.reserved_at is not null or a.issued_at<clock_timestamp()-interval '2 minutes'
 or a.owner_id is distinct from (i->>'ownerId')::uuid
 or a.mailbox_key is distinct from ks_trial_execution_private.trial_mailbox_key(i->>'email')
 or a.email_hash is distinct from i->>'emailHash'
 or a.confirmed_at is distinct from (i->>'confirmedAt')::timestamptz
 or a.session_id is distinct from (i->>'sessionId')::uuid then return false;end if;
 -- Check again under the same transaction/advisory lock. Existing pilot and
 -- public reservations both count toward the initial rolling safety cap.
 if ks_trial_execution_private.public_trial_budget_used()>=c.daily_limit
 or (select count(*) from ks_trial_execution_private.public_admissions where reserved_at>=c.starts_at)>=c.rollout_limit then return false;end if;
 update ks_trial_execution_private.public_admissions set reserved_at=clock_timestamp() where admission_id=p_admission and reserved_at is null;
 return found;
end$$;
revoke all on function ks_trial_execution_private.canonical_trial_mailbox(text),ks_trial_execution_private.trial_mailbox_key(text),
 ks_trial_execution_private.public_trial_window_open(jsonb),ks_trial_execution_private.public_trial_identity_eligible(jsonb),
 ks_trial_execution_private.public_trial_admit(jsonb),ks_trial_execution_private.public_trial_reserve(uuid,jsonb),ks_trial_execution_private.public_trial_budget_used() from public,anon,authenticated,service_role,ks_trial_execution_worker;
commit;
