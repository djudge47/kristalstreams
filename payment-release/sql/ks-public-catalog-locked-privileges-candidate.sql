-- SOURCE ONLY: run after both public catalog schema candidates, while every
-- live admission and automatic dispatch gate is locked. Grants are not activation.
-- Verified in a disposable native PostgreSQL 15.14 database.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if exists(select 1 from ks_auto_execution_gateway.control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_policy where enabled or public_checkout_enabled)
 or exists(select 1 from public.ks_live_checkout_control where enabled)
 or exists(select 1 from public.ks_live_provisioning_attempts where state<>'credentials_ready')
 or exists(select 1 from public.ks_setup_order_queue where livemode and fulfillment_status='awaiting_activation')
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_holds)
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_releases)
 then raise exception 'public_catalog_privileges_require_locked_clear_baseline'; end if;
 if not exists(select 1 from pg_roles where rolname='ks_auto_order_worker' and rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb)
 then raise exception 'automatic_worker_role_mismatch';end if;
end$$;
-- No direct access to private ledger, holds, approvals or credential tables.
revoke all on schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;
revoke all on all tables in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;
revoke all on all functions in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;
grant usage on schema ks_auto_execution_gateway to ks_auto_order_worker;
grant execute on function
 ks_auto_execution_gateway.claim_next(),
 ks_auto_execution_gateway.read_policy(uuid,text),
 ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz),
 ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb),
 ks_auto_execution_gateway.notify_claim(uuid,text,jsonb)
 to ks_auto_order_worker;
-- Only the authenticated backend service may invoke the new admission
-- and recovery RPCs; no browser role receives a direct database grant.
revoke all on function
 public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz),
 public.ks_bind_public_new_checkout(uuid,uuid,text),
 public.ks_public_checkout_recovery_candidates(uuid,uuid),
 public.ks_release_expired_public_checkout(uuid,uuid,text,timestamptz),
 public.ks_find_live_login_reference(uuid),
 public.ks_read_verified_live_login(uuid,text,text,integer,text,integer,boolean)
 from public,anon,authenticated,authenticator,service_role,ks_saved_order_worker,ks_live_order_worker,ks_auto_order_worker;
grant execute on function
 public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz),
 public.ks_bind_public_new_checkout(uuid,uuid,text),
 public.ks_public_checkout_recovery_candidates(uuid,uuid),
 public.ks_release_expired_public_checkout(uuid,uuid,text,timestamptz),
 public.ks_find_live_login_reference(uuid),
 public.ks_read_verified_live_login(uuid,text,text,integer,text,integer,boolean)
 to service_role;
-- Preserve the existing paid-receipt/status and legacy customer grants. Never
-- grant raw fulfillment, plaintext login tables, provider mutation RPCs or
-- unconstrained checkout request creation to the service or browser roles.
do $$
declare role_name text; f regprocedure; t regclass;
begin
 for role_name in select unnest(array['anon','authenticated','authenticator','service_role','ks_auto_order_worker']) loop
  foreach t in array array['ks_auto_execution_gateway.public_checkout_holds'::regclass,'ks_auto_execution_gateway.public_checkout_releases'::regclass,'ks_auto_execution_gateway.dispatch_ledger'::regclass,'ks_auto_execution_gateway.dispatch_policy'::regclass,'public.ks_live_provisioning_attempts'::regclass,'public.ks_live_streaming_logins'::regclass] loop
   if has_table_privilege(role_name,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'public_catalog_direct_table_grant_denied';end if;
  end loop;
 end loop;
 foreach f in array array[
  'public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz)'::regprocedure,
  'public.ks_bind_public_new_checkout(uuid,uuid,text)'::regprocedure,
  'public.ks_public_checkout_recovery_candidates(uuid,uuid)'::regprocedure,
  'public.ks_release_expired_public_checkout(uuid,uuid,text,timestamptz)'::regprocedure,
  'public.ks_find_live_login_reference(uuid)'::regprocedure,
  'public.ks_read_verified_live_login(uuid,text,text,integer,text,integer,boolean)'::regprocedure
 ] loop
  if not has_function_privilege('service_role',f,'EXECUTE') then raise exception 'public_catalog_service_grant_missing';end if;
  for role_name in select unnest(array['anon','authenticated','ks_saved_order_worker','ks_live_order_worker','ks_auto_order_worker']) loop
   if has_function_privilege(role_name,f,'EXECUTE') then raise exception 'public_catalog_unexpected_execute_grant';end if;
  end loop;
 end loop;
 foreach f in array array[
  'ks_auto_execution_gateway.claim_next()'::regprocedure,
  'ks_auto_execution_gateway.read_policy(uuid,text)'::regprocedure,
  'ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz)'::regprocedure,
  'ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb)'::regprocedure,
  'ks_auto_execution_gateway.notify_claim(uuid,text,jsonb)'::regprocedure
 ] loop
  if not has_function_privilege('ks_auto_order_worker',f,'EXECUTE') then raise exception 'public_catalog_worker_grant_missing';end if;
  for role_name in select unnest(array['anon','authenticated','service_role','authenticator','ks_live_order_worker','ks_saved_order_worker']) loop
   if has_function_privilege(role_name,f,'EXECUTE') then raise exception 'public_catalog_unexpected_worker_grant';end if;
  end loop;
 end loop;
 if has_function_privilege('service_role','public.ks_reserve_live_checkout_request(uuid,uuid,text,integer,text,text,text)','EXECUTE')
 or has_function_privilege('service_role','public.ks_bind_live_checkout_request(uuid,uuid,text)','EXECUTE')
 or exists(select 1 from ks_auto_execution_gateway.control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_policy where enabled or public_checkout_enabled)
 then raise exception 'public_catalog_scope_or_lock_mismatch';end if;
end$$;
commit;
