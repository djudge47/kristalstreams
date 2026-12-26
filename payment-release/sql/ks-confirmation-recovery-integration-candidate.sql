-- LOCKED candidate, not an automatic migration. No grants/login/route activation.
-- Existing outbox first_attempt_at and its immutable payload are never reset.
create role ks_confirmation_recovery_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema ks_confirmation_recovery;
revoke all on schema ks_confirmation_recovery from public,anon,authenticated,service_role,authenticator;
create table ks_confirmation_recovery.control(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 operator_id uuid references auth.users(id) on delete restrict,
 check(not enabled or operator_id is not null)
);
insert into ks_confirmation_recovery.control(singleton) values(true);
create table ks_confirmation_recovery.reviews(
 id uuid primary key default gen_random_uuid(),
 session_id text not null references public.ks_live_confirmation_outbox(checkout_session_id),
 approver uuid not null references auth.users(id),
 auth_session uuid not null,
 snapshot jsonb not null,
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 reviewed_at timestamptz not null default clock_timestamp(),
 evidence text not null check(evidence='reviewed_no_acceptance_found')
);
create table ks_confirmation_recovery.dispatches(
 session_id text primary key references public.ks_live_confirmation_outbox(checkout_session_id),
 review_id uuid not null unique references ks_confirmation_recovery.reviews(id),
 claim_id uuid not null unique default gen_random_uuid(),
 state text not null check(state in ('claimed','accepted','uncertain')),
 claimed_at timestamptz not null default clock_timestamp(),
 finished_at timestamptz,
 provider_id text unique,
 check((state='accepted')=(provider_id is not null)),
 check((state='claimed')=(finished_at is null))
);
alter table ks_confirmation_recovery.control enable row level security;
alter table ks_confirmation_recovery.reviews enable row level security;
alter table ks_confirmation_recovery.dispatches enable row level security;
revoke all on all tables in schema ks_confirmation_recovery from public,anon,authenticated,service_role,authenticator,ks_confirmation_recovery_worker;

create function ks_confirmation_recovery.assert_operator(actor uuid,auth_session uuid,expiry bigint) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if session_user<>'ks_confirmation_recovery_worker' or actor is null or auth_session is null or expiry is null
 or expiry<=extract(epoch from clock_timestamp()) or expiry>extract(epoch from clock_timestamp()+interval '2 hours')
 or not exists(select 1 from ks_confirmation_recovery.control c where singleton and enabled and operator_id=actor)
 or not exists(select 1 from public.ks_live_checkout_control c where singleton and not enabled)
 or not exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=actor and s.id=auth_session and u.email_confirmed_at is not null and not u.is_anonymous
   and (u.banned_until is null or u.banned_until<=clock_timestamp()) and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
end $$;

-- Read only: never return username, login envelope, password or original message payload.
create function ks_confirmation_recovery.snapshot(ref text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'sessionId',r.checkout_session_id,'ownerId',r.user_id,'intentId',r.payment_intent_id,
  'amountCents',r.amount_cents,'tier',r.tier,'connections',r.connections,
  'orderState','setup_complete','loginEligible',true,'linkVerified',true,'originalAccepted',false,
  'originalAttemptAt',to_char(o.first_attempt_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'expiresAt',to_char(b.service_expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'recipient',o.recipient,'verifiedRecipient',lower(btrim(u.email)))
 from public.ks_payment_receipts r join public.ks_live_confirmation_outbox o using(checkout_session_id)
 join public.ks_live_billing_bindings b on b.checkout_session_id=r.checkout_session_id and b.user_id=r.user_id and b.payment_intent_id=r.payment_intent_id
 join public.iptv_customers c on c.id=b.customer_id join auth.users u on u.id=r.user_id
 join public.ks_crm_portal_links k on k.customer_id=c.id and k.user_id=r.user_id
 join public.iptv_payments v on v.id=b.payment_id and v.customer_id=c.id
 where r.checkout_session_id=ref and ref ~ '^cs_live_[A-Za-z0-9]{1,180}$' and r.livemode and not r.activated
 and o.user_id=r.user_id and o.sent_at is null and o.provider_email_id is null
 and o.first_attempt_at<=statement_timestamp()-interval '23 hours' and b.service_expires_at>statement_timestamp()
 and r.currency='usd' and b.currency='usd' and b.amount_cents=r.amount_cents
 and c.account_status='active' and c.payment_status='paid' and not c.trial
 and c.expiration_at=b.service_expires_at and c.connections_allowed=r.connections
 and v.payment_status='paid' and v.payment_method='stripe_checkout' and v.reference=ref and v.amount*100=r.amount_cents
 and k.email_at_link=o.recipient and lower(btrim(u.email))=o.recipient and lower(btrim(c.email))=o.recipient
 and k.confirmed_at_link=u.email_confirmed_at and u.email_confirmed_at is not null
 and public.ks_read_verified_live_payment_status(r.user_id,ref,r.payment_intent_id,r.amount_cents,r.tier,r.connections)->>'state'='setup_complete'
 and public.ks_read_live_streaming_login(r.user_id,ref,false) is not null
$$;
-- Worker invokes only fixed functions; owner review is bound to exact snapshot and authenticated session.
create function ks_confirmation_recovery.read_order(actor uuid,auth_session uuid,expiry bigint,ref text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cur jsonb; rev ks_confirmation_recovery.reviews%rowtype; st text;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 select state into st from ks_confirmation_recovery.dispatches where session_id=ref;
 if st is not null then return jsonb_build_object('recoveryState',st);end if;
 cur:=ks_confirmation_recovery.snapshot(ref);
 if cur is null then return jsonb_build_object('record',null);end if;
 select * into rev from ks_confirmation_recovery.reviews where reviews.session_id=ref and reviews.approver=actor
 and reviews.auth_session=read_order.auth_session and reviews.snapshot=cur order by reviewed_at desc,id desc limit 1;
 return jsonb_build_object('record',cur,'review',case when rev.id is null then null else jsonb_build_object(
 'approved',true,'providerSearchReviewed',true,'originalAcceptanceFound',false,'approverId',rev.approver,
 'approvedAt',to_char(rev.reviewed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'digest',rev.digest) end);
end $$;
create function ks_confirmation_recovery.approve_order(actor uuid,auth_session uuid,expiry bigint,ref text,expected jsonb,review_digest text,evidence text) returns boolean
language plpgsql security definer set search_path='' as $$
declare cur jsonb;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if evidence is distinct from 'reviewed_no_acceptance_found' or review_digest is null or review_digest !~ '^[a-f0-9]{64}$' then return false;end if;
 perform 1 from public.ks_live_confirmation_outbox where checkout_session_id=ref for update;
 cur:=ks_confirmation_recovery.snapshot(ref);
 if cur is null or cur is distinct from expected or exists(select 1 from ks_confirmation_recovery.dispatches where session_id=ref) then return false;end if;
 insert into ks_confirmation_recovery.reviews(session_id,approver,auth_session,snapshot,digest,evidence)
 values(ref,actor,auth_session,cur,review_digest,evidence);
 return true;
end $$;
create function ks_confirmation_recovery.claim_order(actor uuid,auth_session uuid,expiry bigint,ref text,review_digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cur jsonb; rev ks_confirmation_recovery.reviews%rowtype; claim uuid;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 -- Same lock as the original outbox acceptance path; the legacy retry remains expired.
 perform 1 from public.ks_live_confirmation_outbox where checkout_session_id=ref for update;
 cur:=ks_confirmation_recovery.snapshot(ref);
 if cur is null then return jsonb_build_object('claimed',false);end if;
 select * into rev from ks_confirmation_recovery.reviews where reviews.session_id=ref and reviews.approver=actor
 and reviews.auth_session=claim_order.auth_session and reviews.snapshot=cur and reviews.digest=review_digest
 and reviewed_at>clock_timestamp()-interval '10 minutes' order by reviewed_at desc,id desc limit 1;
 if rev.id is null then return jsonb_build_object('claimed',false);end if;
 insert into ks_confirmation_recovery.dispatches(session_id,review_id,state) values(ref,rev.id,'claimed')
 on conflict(session_id) do nothing returning claim_id into claim;
 if claim is null then return jsonb_build_object('claimed',false);end if;
 return jsonb_build_object('claimed',true,'digest',rev.digest,'claimId',claim);
end $$;
create function ks_confirmation_recovery.finish_order(actor uuid,auth_session uuid,expiry bigint,ref text,claim uuid,email_id text) returns boolean
language plpgsql security definer set search_path='' as $$
declare d ks_confirmation_recovery.dispatches%rowtype; result jsonb;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if email_id is null or email_id !~ '^[A-Za-z0-9_-]{1,200}$' then return false;end if;
 perform 1 from public.ks_live_confirmation_outbox where checkout_session_id=ref for update;
 select * into d from ks_confirmation_recovery.dispatches where session_id=ref and claim_id=claim for update;
 if not found or d.state<>'claimed' or not exists(select 1 from ks_confirmation_recovery.reviews x where x.id=d.review_id and x.approver=actor and x.auth_session=finish_order.auth_session) then return false;end if;
 -- Atomically record the actual recovery receipt in both the existing outbox and separate recovery audit.
 result:=public.ks_finish_live_confirmation(ref,email_id);
 if result->>'status' is distinct from 'sent' then raise exception 'recovery_receipt_not_saved';end if;
 update ks_confirmation_recovery.dispatches set state='accepted',finished_at=clock_timestamp(),provider_id=email_id where session_id=ref;
 return true;
end $$;
create function ks_confirmation_recovery.uncertain_order(actor uuid,auth_session uuid,expiry bigint,ref text,claim uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 update ks_confirmation_recovery.dispatches d set state='uncertain',finished_at=clock_timestamp()
 where d.session_id=ref and d.claim_id=claim and d.state='claimed'
 and exists(select 1 from ks_confirmation_recovery.reviews x where x.id=d.review_id and x.approver=actor and x.auth_session=uncertain_order.auth_session);
end $$;
revoke all on all functions in schema ks_confirmation_recovery from public,anon,authenticated,service_role,authenticator,ks_confirmation_recovery_worker;
-- No usage, EXECUTE, or login granted; activation requires reviewed separate migration.
