-- DISPOSABLE POSTGRES ONLY: reuse the existing attempt, dispatch, billing,
-- CRM link and payment status transactions; do not install in production.
begin;
do $$begin
 if current_setting('ks.paid_choice_disposable_ack',true) is distinct from 'synthetic-paid-choice-native-v1'
 or current_database()<>'postgres' or current_setting('listen_addresses')<>'127.0.0.1'
 or session_user<>'postgres' then raise exception 'disposable_fixture_required';end if;
end$$;
create table ks_paid_choice_private.activation_bindings(
 attempt_id uuid primary key references public.ks_live_provisioning_attempts(attempt_id) on delete restrict deferrable initially deferred,
 choice_id uuid not null unique references ks_paid_choice_private.reservations(choice_id) on delete restrict,
 credential_mode text not null check(credential_mode in ('custom','generated'))
);
alter table ks_paid_choice_private.activation_bindings enable row level security;
revoke all on ks_paid_choice_private.activation_bindings from public,anon,authenticated,service_role,ks_auto_order_worker;
create trigger paid_choice_activation_immutable before update or delete on ks_paid_choice_private.activation_bindings for each row execute function public.ks_guard_live_completion_history();

-- The reviewed existing guard is retained verbatim except for accepting
-- envelope version 2. The companion trigger below enforces the version's
-- immutable choice binding. Fail if the baseline does not have the exact guard.
do $$
declare original text; old_clause constant text:='or new.login_envelope->>''version'' is distinct from ''1''';
begin
 select pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure) into original;
 if (length(original)-length(replace(original,old_clause,'')))<>length(old_clause) then raise exception 'unexpected_attempt_guard_baseline';end if;
 execute replace(original,old_clause,'or (new.login_envelope->>''version'' is distinct from ''1'' and new.login_envelope->>''version'' is distinct from ''2'')');
end$$;
create function ks_paid_choice_private.guard_activation_version() returns trigger language plpgsql security definer set search_path='' as $$
declare c ks_paid_choice_private.reservations%rowtype; b ks_paid_choice_private.activation_bindings%rowtype;
begin
 select * into c from ks_paid_choice_private.reservations where checkout_session_id=new.checkout_session_id;
 if not found then
  if new.login_envelope->'version' is distinct from '1'::jsonb or exists(select 1 from ks_paid_choice_private.activation_bindings where attempt_id=new.attempt_id) then raise exception 'legacy_activation_binding_required';end if;
  return new;
 end if;
 select * into b from ks_paid_choice_private.activation_bindings where attempt_id=new.attempt_id;
 if not found or b.choice_id is distinct from c.choice_id or c.owner_id is distinct from new.user_id or new.login_envelope->'version' is distinct from '2'::jsonb then raise exception 'paid_choice_activation_binding_required';end if;
 return new;
end$$;
revoke all on function ks_paid_choice_private.guard_activation_version() from public,anon,authenticated,service_role,ks_auto_order_worker;
create trigger ks_paid_choice_activation_version before insert on public.ks_live_provisioning_attempts for each row execute function ks_paid_choice_private.guard_activation_version();

create function ks_paid_choice_private.load_activation(p_claim uuid,p_attempt uuid,p_owner uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a jsonb; c ks_paid_choice_private.reservations%rowtype; b ks_paid_choice_private.activation_bindings%rowtype;
begin
 if session_user<>'ks_auto_order_worker' or auth.uid() is not null then raise exception 'paid_choice_worker_required';end if;
 a:=ks_auto_execution_gateway.invoke_claim(p_claim,'load',jsonb_build_object('p_attempt',p_attempt,'p_owner',p_owner));
 select * into b from ks_paid_choice_private.activation_bindings where attempt_id=p_attempt;
 if not found or a->'envelope'->'version' is distinct from '2'::jsonb then raise exception 'paid_choice_activation_binding_required';end if;
 select * into c from ks_paid_choice_private.reservations where choice_id=b.choice_id and owner_id=p_owner and checkout_session_id=a->>'sessionId';
 if not found then raise exception 'paid_choice_activation_binding_required';end if;
 return a||jsonb_build_object('choiceId',c.choice_id,'requestId',c.request_id,'orderDigest',c.order_digest,'credentialMode',b.credential_mode);
end$$;

create function ks_paid_choice_private.reserve_activation(p_claim uuid,p_args jsonb,p_choice uuid,p_request uuid,p_order text,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; h jsonb; a public.ks_live_provisioning_attempts%rowtype; b ks_paid_choice_private.activation_bindings%rowtype; attempt uuid;
begin
 if session_user<>'ks_auto_order_worker' or auth.uid() is not null or current_setting('transaction_isolation')<>'read committed' then raise exception 'paid_choice_worker_required';end if;
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>18000 or p_mode is null or p_mode not in ('custom','generated') or p_choice is null or p_request is null or p_order is null or p_order!~'^[a-f0-9]{64}$' or p_args->'p_envelope'->'version' is distinct from '2'::jsonb then raise exception 'paid_choice_activation_binding_required';end if;
 attempt:=(p_args->>'p_attempt')::uuid;
 if attempt is null then raise exception 'paid_choice_activation_binding_required';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim for update;
 if not found or c.owner_id::text is distinct from p_args->>'p_owner' or c.checkout_session_id is distinct from p_args->>'p_session' or c.payment_intent_id is distinct from p_args->>'p_intent' then raise exception 'paid_choice_activation_binding_required';end if;
 h:=ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment(c.owner_id,p_request,c.checkout_session_id,c.payment_intent_id,p_order);
 if h->'reservation'->>'choice_id' is distinct from p_choice::text then raise exception 'paid_choice_activation_binding_required';end if;
 select * into a from public.ks_live_provisioning_attempts where checkout_session_id=c.checkout_session_id;
 if found then
  select * into b from ks_paid_choice_private.activation_bindings where attempt_id=a.attempt_id;
  if not found or b.choice_id is distinct from p_choice or b.credential_mode is distinct from p_mode or a.binding_hash is distinct from p_args->>'p_digest' then raise exception 'paid_choice_activation_binding_required';end if;
  return ks_paid_choice_private.load_activation(p_claim,a.attempt_id,c.owner_id);
 end if;
 insert into ks_paid_choice_private.activation_bindings values(attempt,p_choice,p_mode);
 -- Existing policy, safe receipt/route checks, unique owner/session/username,
 -- and original worker gateway are still mandatory. Any failure rolls back
 -- both this sidecar and the attempt; no separate provider dispatch lock.
 if ks_auto_execution_gateway.invoke_claim(p_claim,'reserve',p_args) is distinct from 'true'::jsonb then raise exception 'paid_choice_activation_not_reserved';end if;
 return ks_paid_choice_private.load_activation(p_claim,attempt,c.owner_id);
end$$;
revoke all on function ks_paid_choice_private.reserve_activation(uuid,jsonb,uuid,uuid,text,text),ks_paid_choice_private.load_activation(uuid,uuid,uuid) from public,anon,authenticated,service_role,ks_auto_order_worker;
grant execute on function ks_paid_choice_private.reserve_activation(uuid,jsonb,uuid,uuid,text,text),ks_paid_choice_private.load_activation(uuid,uuid,uuid) to ks_auto_order_worker;

-- Route one already-admitted automatic claim by its trusted checkout binding.
-- No client flag, Stripe metadata, guessed username, or error fallback selects v1/v2.
create function ks_paid_choice_private.activation_version_for_claim(p_claim uuid) returns integer
language plpgsql stable security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; selected boolean; a public.ks_live_provisioning_attempts%rowtype;
begin
 if session_user<>'ks_auto_order_worker' or auth.uid() is not null then raise exception 'paid_choice_worker_required';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found then raise exception 'automatic_claim_required';end if;
 selected:=exists(select 1 from ks_paid_choice_private.reservations where checkout_session_id=c.checkout_session_id and owner_id=c.owner_id);
 if exists(select 1 from ks_paid_choice_private.reservations where checkout_session_id=c.checkout_session_id and owner_id<>c.owner_id) then raise exception 'paid_choice_activation_binding_required';end if;
 select * into a from public.ks_live_provisioning_attempts where checkout_session_id=c.checkout_session_id;
 if found and (a.user_id is distinct from c.owner_id or a.payment_intent_id is distinct from c.payment_intent_id or a.login_envelope->'version' is distinct from to_jsonb(case when selected then 2 else 1 end)) then raise exception 'paid_choice_activation_binding_required';end if;
 return case when selected then 2 else 1 end;
end$$;
revoke all on function ks_paid_choice_private.activation_version_for_claim(uuid) from public,anon,authenticated,service_role,ks_auto_order_worker;
grant execute on function ks_paid_choice_private.activation_version_for_claim(uuid) to ks_auto_order_worker;

-- Use the existing verified billing/identity/expiry reader, and supply the
-- additional AEAD binding only to the explicit server-side reveal path.
create function public.ks_read_verified_paid_choice_login(p_owner uuid,p_session text,p_intent text,p_amount integer,p_tier text,p_connections integer,p_reveal boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb; b ks_paid_choice_private.activation_bindings%rowtype; c ks_paid_choice_private.reservations%rowtype; a public.ks_live_provisioning_attempts%rowtype;
begin
 r:=public.ks_read_verified_live_login(p_owner,p_session,p_intent,p_amount,p_tier,p_connections,p_reveal);
 if r is null then return null;end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=(r->>'attemptId')::uuid and user_id=p_owner and checkout_session_id=p_session and payment_intent_id=p_intent and state='credentials_ready';
 if not found then return null;end if;
 -- Existing completed v1 rows use precisely the old representation.
 if a.login_envelope->'version'='1'::jsonb then return r;end if;
 select * into b from ks_paid_choice_private.activation_bindings where attempt_id=a.attempt_id;
 if not found or a.login_envelope->'version' is distinct from '2'::jsonb then return null;end if;
 select * into c from ks_paid_choice_private.reservations where choice_id=b.choice_id and owner_id=p_owner and checkout_session_id=p_session;
 if not found then return null;end if;
 if p_reveal is true then
  return r||jsonb_build_object('choiceId',c.choice_id,'requestId',c.request_id,'orderDigest',c.order_digest,'credentialMode',b.credential_mode,'reviewDigest',a.binding_hash,'paymentIntentId',a.payment_intent_id,'ownerId',a.user_id,'sessionId',a.checkout_session_id);
 end if;
 return r;
end$$;
revoke all on function public.ks_read_verified_paid_choice_login(uuid,text,text,integer,text,integer,boolean) from public,anon,authenticated,service_role,ks_auto_order_worker;
grant execute on function public.ks_read_verified_paid_choice_login(uuid,text,text,integer,text,integer,boolean) to service_role;
commit;
