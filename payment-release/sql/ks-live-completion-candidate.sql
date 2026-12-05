-- CANDIDATE ONLY: install after locked storage in disposable schema; no production grants.
create table public.ks_live_paid_fulfillments (
 attempt_id uuid primary key references public.ks_live_provisioning_attempts(attempt_id) on delete restrict,
 checkout_session_id text not null unique references public.ks_payment_receipts(checkout_session_id) on delete restrict,
 user_id uuid not null unique references auth.users(id) on delete restrict,
 crm_customer_id uuid not null unique references public.iptv_customers(id) on delete restrict,
 approver_id uuid not null references auth.users(id) on delete restrict,
 approval_hash text not null unique check(approval_hash ~ '^[a-f0-9]{64}$'),
 credit_cost_units bigint not null check(credit_cost_units>0),
 balance_before_units bigint not null check(balance_before_units>=credit_cost_units),
 claimed_at timestamptz not null,
 completed_at timestamptz not null default clock_timestamp()
);
create table public.ks_live_streaming_logins (
 attempt_id uuid primary key references public.ks_live_paid_fulfillments(attempt_id) on delete restrict,
 checkout_session_id text not null unique references public.ks_payment_receipts(checkout_session_id) on delete restrict,
 user_id uuid not null unique references auth.users(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp()
);
alter table public.ks_live_paid_fulfillments enable row level security;
alter table public.ks_live_streaming_logins enable row level security;
revoke all on public.ks_live_paid_fulfillments,public.ks_live_streaming_logins from public,anon,authenticated,service_role;
create function public.ks_guard_live_completion_history() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 raise exception 'live_completion_history_immutable';
end; $$;
create trigger ks_live_fulfillment_history before update or delete on public.ks_live_paid_fulfillments for each row execute function public.ks_guard_live_completion_history();
create trigger ks_live_login_history before update or delete on public.ks_live_streaming_logins for each row execute function public.ks_guard_live_completion_history();
create or replace function public.ks_guard_live_provisioning_attempt() returns trigger
language plpgsql security invoker set search_path='' as $$
declare r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype; route jsonb;
begin
 if tg_op='DELETE' then raise exception 'live_attempt_history_immutable'; end if;
 if tg_op='INSERT' then
  if new.state<>'reserved' or new.provider_line_id is not null or new.provider_expires_at is not null then raise exception 'reserved_live_attempt_required'; end if;
  if (select array_agg(k order by k) from jsonb_object_keys(new.login_envelope) k) is distinct from array['ciphertext','iv','keyId','tag','version']::text[]
   or new.login_envelope->>'version' is distinct from '1'
   or coalesce(new.login_envelope->>'keyId','') !~ '^[A-Za-z0-9_-]{1,32}$'
   or coalesce(new.login_envelope->>'iv','') !~ '^[A-Za-z0-9+/]{16}$'
   or coalesce(new.login_envelope->>'tag','') !~ '^[A-Za-z0-9+/]{22}==$'
   or coalesce(new.login_envelope->>'ciphertext','') !~ '^[A-Za-z0-9+/]+={0,2}$'
   or length(new.login_envelope->>'ciphertext') not between 32 and 2048
   or exists(select 1 from unnest(new.bouquet_ids) b where b is null or b<=0)
   or cardinality(new.bouquet_ids)<>(select count(distinct b) from unnest(new.bouquet_ids) b)
   then raise exception 'invalid_live_attempt_binding'; end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=new.checkout_session_id for update;
  if not found or r.livemode is distinct from true or r.activated is distinct from false or r.expires_at is not null
   or r.user_id is distinct from new.user_id or r.payment_intent_id is distinct from new.payment_intent_id
   or r.connections is distinct from new.connections or r.currency is distinct from 'usd'
   or new.package_months is distinct from (case r.tier when 'bronze' then 1 when 'silver' then 3 when 'gold' then 6 when 'platinum' then 12 end)
   then raise exception 'verified_live_receipt_required'; end if;
  select * into q from public.ks_setup_order_queue where checkout_session_id=new.checkout_session_id;
  if not found or q.fulfillment_status is distinct from 'awaiting_activation'
   or (q.payment_intent_id,q.user_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
    is distinct from (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
   then raise exception 'live_queue_mismatch'; end if;
  route:=public.ks_paid_order_route_candidate(new.checkout_session_id);
  if route->>'destination' is distinct from 'new_service_review' or route->>'reason' is distinct from 'new_service_requested'
   or route->>'request_kind' is distinct from 'new_service' or route->>'user_id' is distinct from new.user_id::text
   or route->>'payment_intent_id' is distinct from new.payment_intent_id or route->>'livemode' is distinct from 'true'
   then raise exception 'live_order_requires_review'; end if;
  if public.ks_assert_preview_new_customer(new.user_id) is distinct from true then raise exception 'existing_service_requires_review'; end if;
 else
  if (to_jsonb(new)-array['state','provider_line_id','provider_expires_at','updated_at']) is distinct from (to_jsonb(old)-array['state','provider_line_id','provider_expires_at','updated_at']) then raise exception 'immutable_live_attempt_binding'; end if;
  if not ((old.state='reserved' and new.state='dispatching') or (old.state='dispatching' and new.state in ('provider_verified','reconciliation_required')) or (old.state='provider_verified' and new.state='credentials_ready')) then raise exception 'invalid_live_attempt_transition'; end if;
  if not exists(select 1 from public.ks_live_reseller_dispatches d where d.attempt_id=old.attempt_id and d.reseller_id=old.reseller_id) then raise exception 'live_dispatch_claim_required'; end if;
  if old.state='provider_verified' and (new.provider_line_id,new.provider_expires_at) is distinct from (old.provider_line_id,old.provider_expires_at) then raise exception 'immutable_provider_result'; end if;
  if new.state='credentials_ready' and not exists(select 1 from public.ks_live_paid_fulfillments f join public.ks_live_streaming_logins l using(attempt_id) where f.attempt_id=old.attempt_id and f.checkout_session_id=old.checkout_session_id and f.user_id=old.user_id and l.checkout_session_id=f.checkout_session_id and l.user_id=f.user_id) then raise exception 'live_completion_binding_required'; end if;
  if new.state='provider_verified' and (new.provider_expires_at < clock_timestamp()+make_interval(days=>27*new.package_months) or new.provider_expires_at > clock_timestamp()+make_interval(days=>32*new.package_months)) then raise exception 'provider_expiry_requires_review'; end if;
 end if;
 new.updated_at:=clock_timestamp();return new;
end; $$;

create or replace function public.ks_guard_live_dispatch() returns trigger language plpgsql security invoker set search_path='' as $$
declare a public.ks_live_provisioning_attempts%rowtype;
begin
 if tg_op='DELETE' then
  if not exists(select 1 from public.ks_live_provisioning_attempts stored_attempt join public.ks_live_paid_fulfillments f using(attempt_id) join public.ks_live_streaming_logins l using(attempt_id) join public.ks_setup_order_queue q on q.checkout_session_id=f.checkout_session_id
   where stored_attempt.attempt_id=old.attempt_id and stored_attempt.state='credentials_ready' and q.fulfillment_status='setup_complete' and f.approval_hash=old.approval_hash and f.user_id=stored_attempt.user_id and l.user_id=stored_attempt.user_id and l.checkout_session_id=stored_attempt.checkout_session_id)
  then raise exception 'live_dispatch_remains_locked_until_atomic_completion'; end if;
  return old;
 end if;
 if tg_op<>'INSERT' then raise exception 'live_dispatch_immutable'; end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=new.attempt_id for update;
 if not found or a.state<>'reserved' or a.reseller_id is distinct from new.reseller_id or a.credit_cost_units is distinct from new.credit_cost_units
 or new.approval_expires_at<=clock_timestamp() or new.approval_expires_at>clock_timestamp()+interval '2 minutes'
 or new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '2 minutes' then raise exception 'bounded_live_approval_required'; end if;
 return new;
end; $$;
CREATE OR REPLACE FUNCTION public.ks_guard_setup_order_queue()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.ks_payment_receipts%rowtype;
begin
  if tg_op='DELETE' then raise exception 'setup_order_cannot_be_deleted';end if;
  if tg_op='UPDATE' then
    if (to_jsonb(new)-'fulfillment_status') is distinct from (to_jsonb(old)-'fulfillment_status') then raise exception 'setup_order_binding_is_immutable';end if;
    if old.fulfillment_status in ('requires_review','setup_complete') and new.fulfillment_status<>old.fulfillment_status then raise exception 'setup_order_review_cannot_be_reset';end if;
  end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=new.checkout_session_id;
  if not found or (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
    is distinct from (new.payment_intent_id,new.user_id,new.livemode,new.tier,new.connections,new.duration_days,new.amount_cents,new.currency)
    then raise exception 'verified_setup_receipt_required';end if;
  if (r.activated or r.expires_at is not null) and new.fulfillment_status<>'requires_review' then raise exception 'legacy_setup_requires_review';end if;
  if new.fulfillment_status='setup_complete' then
    if r.livemode then
      if not exists(select 1 from public.ks_paid_renewal_completions c join public.ks_paid_renewal_send_operations o using(operation_id)
        join public.ks_paid_renewal_provider_proofs p using(operation_id) join public.iptv_customers v on v.id=c.customer_id
        where c.checkout_session_id=r.checkout_session_id and c.user_id=r.user_id and o.state in ('provider_verified','complete')
          and p.result_expiry=c.new_expiry and o.result_expiry=c.new_expiry and c.connections=r.connections
          and v.expiration_at=c.new_expiry and v.connections_allowed=c.connections and v.package_name=c.package_name)
        then
        -- Preserve the legacy renewal path without requiring it to read private new-service tables.
        if not has_table_privilege(current_user,'public.ks_live_paid_fulfillments','SELECT')
          or not has_table_privilege(current_user,'public.ks_live_provisioning_attempts','SELECT')
          or not has_table_privilege(current_user,'public.ks_live_streaming_logins','SELECT')
          then raise exception 'paid_renewal_completion_binding_required';end if;
        if not exists(select 1 from public.ks_live_paid_fulfillments f join public.ks_live_provisioning_attempts a using(attempt_id)
          join public.ks_live_streaming_logins l using(attempt_id) join public.iptv_customers v on v.id=f.crm_customer_id
          where f.checkout_session_id=r.checkout_session_id and f.user_id=r.user_id and a.state='credentials_ready'
          and l.checkout_session_id=r.checkout_session_id and l.user_id=r.user_id
          and a.provider_line_id::bigint=v.external_id and a.provider_expires_at=v.expiration_at and v.connections_allowed=r.connections
          and v.source='roomba_live_paid')
        then raise exception 'paid_renewal_completion_binding_required';end if;
      end if;
    elsif not exists(select 1 from public.ks_setup_review_completions s join public.ks_preview_provisioning_attempts a on a.attempt_id=s.attempt_id
      join public.ks_preview_streaming_logins l on l.attempt_id=a.attempt_id
      where s.checkout_session_id=r.checkout_session_id and s.user_id=r.user_id and a.state='credentials_ready'
        and l.user_id=r.user_id and l.checkout_session_id=r.checkout_session_id) then raise exception 'review_completion_binding_required';end if;
  end if;return new;
end; $function$;

create function public.ks_commit_live_paid_setup(p_attempt_id uuid,p_claim_token uuid,p_username text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.ks_live_provisioning_attempts%rowtype; r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype;
 f public.ks_live_paid_fulfillments%rowtype; d public.ks_live_reseller_dispatches%rowtype; c public.iptv_customers%rowtype; p public.profiles%rowtype;
 u record; route jsonb; customer uuid;
begin
 -- Align with the existing receipt recorder: profile before receipt, then attempt and queue.
 select p0.* into p from public.profiles p0 join public.ks_live_provisioning_attempts a0 on a0.user_id=p0.id where a0.attempt_id=p_attempt_id for update of p0;
 if not found then raise exception 'verified_live_completion_required';end if;
 select r0.* into r from public.ks_payment_receipts r0 join public.ks_live_provisioning_attempts a0 on a0.checkout_session_id=r0.checkout_session_id where a0.attempt_id=p_attempt_id for update of r0;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt_id for update;
 if not found or a.claim_token is distinct from p_claim_token or r.livemode is distinct from true or r.user_id is distinct from a.user_id
 or r.payment_intent_id is distinct from a.payment_intent_id or r.activated is distinct from false or r.expires_at is not null
 or p_username is null or p_username !~ '^[A-Za-z0-9_.-]{8,64}$' or encode(sha256(convert_to(p_username,'UTF8')),'hex') is distinct from a.username_hash then raise exception 'verified_live_completion_required';end if;
 select * into q from public.ks_setup_order_queue where checkout_session_id=a.checkout_session_id for update;
 if not found or (q.payment_intent_id,q.user_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency) is distinct from (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency) then raise exception 'live_queue_mismatch';end if;
 select * into f from public.ks_live_paid_fulfillments where attempt_id=a.attempt_id;
 if found then
  select * into c from public.iptv_customers where id=f.crm_customer_id;
  if not found or a.state<>'credentials_ready' or q.fulfillment_status<>'setup_complete' or f.user_id<>a.user_id or f.checkout_session_id<>a.checkout_session_id
  or c.source<>'roomba_live_paid' or c.external_id<>a.provider_line_id::bigint or c.username<>p_username
  or not exists(select 1 from public.ks_live_streaming_logins l where l.attempt_id=a.attempt_id and l.user_id=a.user_id and l.checkout_session_id=a.checkout_session_id)
  then raise exception 'live_completion_binding_changed';end if;
  return jsonb_build_object('ok',true,'state','credentials_ready','replayed',true);
 end if;
 if a.state<>'provider_verified' or a.provider_expires_at<=clock_timestamp() or q.fulfillment_status<>'awaiting_activation' then raise exception 'verified_live_completion_required';end if;
 select * into d from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id and reseller_id=a.reseller_id for update;
 if not found or d.credit_cost_units<>a.credit_cost_units then raise exception 'live_dispatch_claim_required';end if;
 select * into p from public.profiles where id=a.user_id for update;
 if not found then raise exception 'customer_profile_mismatch';end if;
 select id,email,email_confirmed_at,is_anonymous into u from auth.users where id=a.user_id for share;
 if not found or u.is_anonymous is distinct from false or u.email_confirmed_at is null or lower(btrim(u.email)) is distinct from lower(btrim(p.email)) then raise exception 'confirmed_customer_required';end if;
 route:=public.ks_paid_order_route_candidate(a.checkout_session_id);
 if route->>'destination' is distinct from 'new_service_review' or route->>'reason' is distinct from 'new_service_requested' or route->>'user_id' is distinct from a.user_id::text then raise exception 'live_order_requires_review';end if;
 lock table public.iptv_customers in share row exclusive mode;
 if public.ks_assert_preview_new_customer(a.user_id) is distinct from true or exists(select 1 from public.ks_crm_portal_links where user_id=a.user_id)
 or exists(select 1 from public.iptv_customers where external_id=a.provider_line_id::bigint or username=p_username or lower(email)=lower(p.email)) then raise exception 'crm_identity_conflict';end if;
 insert into public.iptv_customers(external_id,username,customer_name,email,package_name,trial,connections_allowed,expiration_at,renewal_at,monthly_price,payment_status,last_payment_at,account_status,source)
 values(a.provider_line_id::bigint,p_username,p.full_name,lower(btrim(p.email)),a.package_months||case when a.package_months=1 then ' Month + ' else ' Months + ' end||a.connections||case when a.connections=1 then ' Connection' else ' Connections' end,false,a.connections,a.provider_expires_at,a.provider_expires_at,round(r.amount_cents::numeric/a.package_months)/100,'paid',clock_timestamp(),'active','roomba_live_paid') returning id into customer;
 insert into public.ks_crm_portal_links(customer_id,user_id,email_at_link,confirmed_at_link,external_id,linked_by) values(customer,a.user_id,lower(btrim(u.email)),u.email_confirmed_at,a.provider_line_id::bigint,d.approver_id);
 insert into public.ks_live_paid_fulfillments(attempt_id,checkout_session_id,user_id,crm_customer_id,approver_id,approval_hash,credit_cost_units,balance_before_units,claimed_at) values(a.attempt_id,a.checkout_session_id,a.user_id,customer,d.approver_id,d.approval_hash,d.credit_cost_units,d.balance_units,d.claimed_at);
 insert into public.ks_live_streaming_logins(attempt_id,checkout_session_id,user_id) values(a.attempt_id,a.checkout_session_id,a.user_id);
 insert into public.iptv_customer_activity(customer_id,activity_type,title,details) values(customer,'roomba_live_paid_setup','Verified paid setup','Verified provider result; login remains encrypted.');
 update public.ks_live_provisioning_attempts set state='credentials_ready' where attempt_id=a.attempt_id;
 update public.ks_setup_order_queue set fulfillment_status='setup_complete' where checkout_session_id=a.checkout_session_id;
 delete from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id;
 -- Receipt remains receipt-only; website profile entitlement and billing ledger are separate release work.
 return jsonb_build_object('ok',true,'state','credentials_ready','replayed',false);
end; $$;
revoke all on function public.ks_commit_live_paid_setup(uuid,uuid,text),public.ks_guard_live_completion_history() from public,anon,authenticated,service_role;
