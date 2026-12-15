-- REVIEW ONLY: execute after verified recoverable backup, protected production
-- artifact acceptance, explicit cutover approval, and public domain promotion.
-- No payment/provider calls, no customer rows or credential values changed.
-- The finite initial authorization is 30 days; worker validity includes one
-- additional day for status/reconciliation, not authorization to dispatch.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$
declare prior ks_auto_execution_gateway.dispatch_policy%rowtype;
 revision_id uuid:=gen_random_uuid();
 expiry timestamptz:=clock_timestamp()+interval '30 days';
 digest text;
 n integer;
begin
 perform 1 from ks_auto_execution_gateway.control where singleton and not enabled for update;
 if not found then raise exception 'activation_requires_locked_control';end if;
 select * into strict prior from ks_auto_execution_gateway.dispatch_policy for update;
 if prior.enabled or prior.public_checkout_enabled or prior.scope<>'designated_bronze_v1'
 or not exists(select 1 from ks_live_execution_gateway.execution_control e join auth.users u on u.id=e.operator_id
     where e.singleton and not e.enabled and e.operator_id=prior.sponsor_id and u.email_confirmed_at is not null
       and u.is_anonymous is false and (u.banned_until is null or u.banned_until<=clock_timestamp()))
 or exists(select 1 from public.ks_live_checkout_control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_holds)
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_releases)
 or exists(select 1 from ks_auto_execution_gateway.package_approval)
 or exists(select 1 from ks_auto_execution_gateway.claims)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_ledger)
 or exists(select 1 from public.ks_live_provisioning_attempts where state<>'credentials_ready')
 or exists(select 1 from public.ks_setup_order_queue where livemode and fulfillment_status='awaiting_activation')
 or exists(select 1 from public.ks_live_checkout_requests where livemode and checkout_session_id is not null and expires_epoch>extract(epoch from clock_timestamp()))
 then raise exception 'activation_preflight_blocked';end if;
 if not exists(select 1 from pg_roles where rolname='ks_auto_order_worker' and rolcanlogin and not rolinherit and not rolsuper and not rolbypassrls and not rolcreatedb and not rolcreaterole)
 or not has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','USAGE')
 or has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','CREATE')
 or (select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='ks_auto_execution_gateway' and has_function_privilege('ks_auto_order_worker',p.oid,'EXECUTE'))<>5
 or exists(select 1 from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='ks_auto_execution_gateway' and c.relkind in ('r','p','v','m') and has_table_privilege('ks_auto_order_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))
 then raise exception 'activation_worker_acl_blocked';end if;
 select encode(sha256(convert_to(regexp_replace(jsonb_build_array(prior.reseller_id,
  jsonb_agg(jsonb_build_array(tier,connections,package_id,fingerprint,cost_units::text,price_cents) order by tier,connections))::text,'\s+','','g'),'UTF8')),'hex'),count(*)
 into digest,n from ks_auto_execution_gateway.verified_package_catalog;
 -- Deliberately require an independently reviewed exact 20-plan provider proof.
 if n<>20 or digest<>'ff99e7fe921e779daac5b83d1dc4eff27cfce2b51da716711dc48077dff35e04' then raise exception 'activation_catalog_changed';end if;
 update ks_auto_execution_gateway.dispatch_policy set scope='public_catalog_v1',revision=revision_id,
  valid_until=expiry,max_order_units=47000000,max_daily_units=47000000,min_reserve_units=2000000,max_daily_orders=3,
  enabled=false,public_checkout_enabled=false where reseller_id=prior.reseller_id;
 insert into ks_auto_execution_gateway.package_approval(reseller_id,policy_revision,package_id,fingerprint,cost_units,enabled)
 select prior.reseller_id,revision_id,package_id,fingerprint,cost_units,true from ks_auto_execution_gateway.verified_package_catalog;
 get diagnostics n=row_count;
 if n<>20 then raise exception 'activation_approval_count';end if;
 execute format('alter role ks_auto_order_worker valid until %L',expiry+interval '1 day');
 -- All activation switches change together, at commit. Legacy designated and
 -- manual execution are deliberately left locked. No test session is created.
 update ks_auto_execution_gateway.dispatch_policy set enabled=true,public_checkout_enabled=true where reseller_id=prior.reseller_id and revision=revision_id;
 update ks_auto_execution_gateway.control set enabled=true,enabled_until=expiry where singleton;
end$$;
commit;
