-- Candidate only. Apply after isolated and native permission rehearsal.
-- A dedicated direct database role, not a PostgREST/JWT role. No login yet.
create role ks_live_order_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema ks_live_execution_gateway;
revoke all on schema ks_live_execution_gateway from public,anon,authenticated,service_role,ks_saved_order_worker,authenticator;
grant usage on schema ks_live_execution_gateway to ks_live_order_worker;
create table ks_live_execution_gateway.execution_control(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 operator_id uuid references auth.users(id) on delete restrict,
 check(not enabled or operator_id is not null)
);
alter table ks_live_execution_gateway.execution_control enable row level security;
revoke all on ks_live_execution_gateway.execution_control from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator;
insert into ks_live_execution_gateway.execution_control(singleton,enabled) values(true,false);
-- Only the dedicated connection may obtain this non-sensitive status.
create function ks_live_execution_gateway.preflight() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if session_user<>'ks_live_order_worker' then raise exception using errcode='42501',message='live_direct_worker_required';end if;
 return (select jsonb_build_object('mode','locked-preflight','executionEnabled',enabled,'operatorConfigured',operator_id is not null,'providerWrites',0,'databaseWrites',0) from ks_live_execution_gateway.execution_control where singleton);
end $$;
-- Defense in depth: exact live operator and a still-existing auth session.
-- The server must verify the access token independently before passing these claims.
create function ks_live_execution_gateway.assert_operator(p_actor uuid,p_auth_session uuid,p_exp bigint) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if session_user<>'ks_live_order_worker' then raise exception using errcode='42501',message='live_direct_worker_required';end if;
 if not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and enabled and operator_id=p_actor)
 then raise exception using errcode='42501',message='live_database_execution_locked';end if;
 if p_actor is null or p_auth_session is null or p_exp is null or p_exp<=extract(epoch from clock_timestamp()) or p_exp>extract(epoch from clock_timestamp()+interval '2 hours')
 or not exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 where u.id=p_actor and s.id=p_auth_session and u.email_confirmed_at is not null and u.is_anonymous=false
 and (u.banned_until is null or u.banned_until<=clock_timestamp()) and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception using errcode='42501',message='live_operator_session_required';end if;
end $$;
-- Internal dispatch gateway; static allowlisted operations only, no dynamic SQL.
-- No operational EXECUTE grant until a separate approved activation stage.
create function ks_live_execution_gateway.invoke(p_actor uuid,p_auth_session uuid,p_exp bigint,p_operation text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a uuid; owner_id uuid; claim uuid;
begin
 perform ks_live_execution_gateway.assert_operator(p_actor,p_auth_session,p_exp);
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>20000 then raise exception 'invalid_live_gateway_arguments';end if;
 if p_operation='ks_reserve_live_provisioning' then
  return to_jsonb(public.ks_reserve_live_provisioning((p_args->>'p_attempt')::uuid,(p_args->>'p_owner')::uuid,p_args->>'p_session',p_args->>'p_intent',p_args->>'p_digest',p_args->>'p_reseller',p_args->>'p_package',(p_args->>'p_months')::integer,(p_args->>'p_connections')::integer,(p_args->>'p_cost')::bigint,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),p_args->>'p_fingerprint',p_args->'p_envelope',p_args->>'p_username_hash'));
 elsif p_operation='ks_load_live_provisioning' then
  return public.ks_load_live_provisioning((p_args->>'p_attempt')::uuid,(p_args->>'p_owner')::uuid);
 elsif p_operation='ks_begin_live_provisioning' then
  if (p_args->>'p_approver')::uuid is distinct from p_actor or (p_args->>'p_expires_at')::timestamptz>to_timestamp(p_exp) then raise exception 'live_approval_operator_changed';end if;
  return to_jsonb(public.ks_begin_live_provisioning((p_args->>'p_attempt')::uuid,(p_args->>'p_claim')::uuid,(p_args->>'p_owner')::uuid,p_args->>'p_digest',p_actor,p_args->>'p_approval_hash',(p_args->>'p_expires_at')::timestamptz,(p_args->>'p_cost')::bigint,(p_args->>'p_balance')::bigint));
 elsif p_operation='ks_verify_live_provisioning' then
  return to_jsonb(public.ks_verify_live_provisioning((p_args->>'p_attempt')::uuid,(p_args->>'p_claim')::uuid,(p_args->>'p_owner')::uuid,p_args->>'p_line',p_args->>'p_reseller',p_args->>'p_package',(p_args->>'p_connections')::integer,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),(p_args->>'p_expires')::timestamptz));
 elsif p_operation='ks_uncertain_live_provisioning' then
  return to_jsonb(public.ks_uncertain_live_provisioning((p_args->>'p_attempt')::uuid,(p_args->>'p_claim')::uuid,(p_args->>'p_owner')::uuid));
 elsif p_operation='ks_commit_live_paid_setup' then
  a:=(p_args->>'p_attempt_id')::uuid;claim:=(p_args->>'p_claim_token')::uuid;owner_id:=(p_args->>'p_owner')::uuid;
  if not exists(select 1 from public.ks_live_provisioning_attempts where attempt_id=a and claim_token=claim and user_id=owner_id) then raise exception 'live_completion_owner_required';end if;
  return public.ks_commit_live_paid_setup(a,claim,p_args->>'p_username');
 end if;
 raise exception using errcode='42501',message='unsupported_live_gateway_operation';
end $$;
revoke all on function ks_live_execution_gateway.preflight(),ks_live_execution_gateway.assert_operator(uuid,uuid,bigint),ks_live_execution_gateway.invoke(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator;
grant execute on function ks_live_execution_gateway.preflight() to ks_live_order_worker;
-- Explicit assertions: no accidental role inheritance or operational permission.
do $$
declare r text; f record;
begin
 if exists(select 1 from pg_roles where rolname='ks_live_order_worker' and (rolcanlogin or rolinherit or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolreplication)) then raise exception 'unsafe_live_worker_role';end if;
 if exists(select 1 from pg_auth_members where member='ks_live_order_worker'::regrole or roleid='ks_live_order_worker'::regrole) then raise exception 'unexpected_live_worker_membership';end if;
 foreach r in array array['anon','authenticated','service_role','ks_saved_order_worker','authenticator'] loop
  if has_schema_privilege(r,'ks_live_execution_gateway','USAGE') then raise exception 'unexpected_gateway_schema_access';end if;
 end loop;
 if has_function_privilege('ks_live_order_worker','ks_live_execution_gateway.invoke(uuid,uuid,bigint,text,jsonb)','EXECUTE') then raise exception 'live_operational_gateway_not_locked';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','ks_live_execution_gateway') and c.relkind in ('r','p','v','m') and has_table_privilege('ks_live_order_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'unexpected_live_worker_table_access';end if;
 for f in select p.oid,n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','auth','ks_live_execution_gateway','ks_saved_execution_gateway','ks_recovery_review_private','ks_saved_worker_api_private','ks_private') and has_schema_privilege('ks_live_order_worker',n.oid,'USAGE') and has_function_privilege('ks_live_order_worker',p.oid,'EXECUTE') loop
  if f.nspname<>'ks_live_execution_gateway' or f.proname<>'preflight' then raise exception 'unexpected_live_worker_function_access: %.%',f.nspname,f.proname;end if;
 end loop;
end $$;
