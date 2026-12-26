-- Restrict the already-installed locked gateway to one order and a finite window.
-- Does not activate the control, configure an operator, grant access or send mail.
alter table ks_confirmation_recovery.control
 add column target_session_id text references public.ks_live_confirmation_outbox(checkout_session_id),
 add column enabled_until timestamptz,
 add constraint recovery_enabled_scope check(not enabled or (target_session_id is not null and enabled_until is not null));

create or replace function ks_confirmation_recovery.assert_operator(actor uuid,auth_session uuid,expiry bigint) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if session_user<>'ks_confirmation_recovery_worker' or actor is null or auth_session is null or expiry is null
 or expiry<=extract(epoch from clock_timestamp()) or expiry>extract(epoch from clock_timestamp()+interval '2 hours')
 or not exists(select 1 from ks_confirmation_recovery.control c where singleton and enabled and operator_id=actor and enabled_until>clock_timestamp())
 or not exists(select 1 from public.ks_live_checkout_control c where singleton and not enabled)
 or not exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=actor and s.id=auth_session and u.email_confirmed_at is not null and not u.is_anonymous
   and (u.banned_until is null or u.banned_until<=clock_timestamp()) and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
end $$;


create or replace function ks_confirmation_recovery.read_order(actor uuid,auth_session uuid,expiry bigint,ref text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cur jsonb; rev ks_confirmation_recovery.reviews%rowtype; st text;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if ref is distinct from (select target_session_id from ks_confirmation_recovery.control where singleton)
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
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

create or replace function ks_confirmation_recovery.approve_order(actor uuid,auth_session uuid,expiry bigint,ref text,expected jsonb,review_digest text,evidence text) returns boolean
language plpgsql security definer set search_path='' as $$
declare cur jsonb;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if ref is distinct from (select target_session_id from ks_confirmation_recovery.control where singleton)
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
 if evidence is distinct from 'reviewed_no_acceptance_found' or review_digest is null or review_digest !~ '^[a-f0-9]{64}$' then return false;end if;
 perform 1 from public.ks_live_confirmation_outbox where checkout_session_id=ref for update;
 cur:=ks_confirmation_recovery.snapshot(ref);
 if cur is null or cur is distinct from expected or exists(select 1 from ks_confirmation_recovery.dispatches where session_id=ref) then return false;end if;
 insert into ks_confirmation_recovery.reviews(session_id,approver,auth_session,snapshot,digest,evidence)
 values(ref,actor,auth_session,cur,review_digest,evidence);
 return true;
end $$;

create or replace function ks_confirmation_recovery.claim_order(actor uuid,auth_session uuid,expiry bigint,ref text,review_digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cur jsonb; rev ks_confirmation_recovery.reviews%rowtype; claim uuid;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if ref is distinct from (select target_session_id from ks_confirmation_recovery.control where singleton)
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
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

create or replace function ks_confirmation_recovery.finish_order(actor uuid,auth_session uuid,expiry bigint,ref text,claim uuid,email_id text) returns boolean
language plpgsql security definer set search_path='' as $$
declare d ks_confirmation_recovery.dispatches%rowtype; result jsonb;
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if ref is distinct from (select target_session_id from ks_confirmation_recovery.control where singleton)
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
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

create or replace function ks_confirmation_recovery.uncertain_order(actor uuid,auth_session uuid,expiry bigint,ref text,claim uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform ks_confirmation_recovery.assert_operator(actor,auth_session,expiry);
 if ref is distinct from (select target_session_id from ks_confirmation_recovery.control where singleton)
 then raise exception using errcode='42501',message='confirmation_recovery_locked';end if;
 update ks_confirmation_recovery.dispatches d set state='uncertain',finished_at=clock_timestamp()
 where d.session_id=ref and d.claim_id=claim and d.state='claimed'
 and exists(select 1 from ks_confirmation_recovery.reviews x where x.id=d.review_id and x.approver=actor and x.auth_session=uncertain_order.auth_session);
end $$;
