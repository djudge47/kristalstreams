-- Read-only operational checkpoint for the candidate rollout. Run in the
-- intended production database using an authorized admin. Aggregates and
-- catalog metadata only; no identity, payment references, passwords or DML.
select current_database() as database,
 current_setting('server_version') as server_version,
 exists(select 1 from pg_namespace where nspname='ks_paid_choice_private') as choice_schema_installed,
 (select count(*) from public.iptv_customers) as crm_count,
 (select count(*) from public.ks_live_provisioning_attempts) as attempts,
 (select count(*) from public.ks_live_provisioning_attempts where state<>'credentials_ready') as unfinished_attempts,
 (select count(*) from public.ks_live_provisioning_attempts where login_envelope->'version'='1'::jsonb) as legacy_attempts,
 (select count(*) from public.ks_live_reseller_dispatches) as active_dispatch_locks,
 (select count(*) from public.ks_setup_order_queue where livemode and fulfillment_status='awaiting_activation') as pending_live_orders,
 (select count(*) from ks_auto_execution_gateway.claims c where not exists(select 1 from public.ks_live_provisioning_attempts a where a.checkout_session_id=c.checkout_session_id and a.payment_intent_id=c.payment_intent_id)) as claims_without_attempt,
 (select count(*) from public.ks_live_checkout_requests where checkout_session_id is null) as unbound_requests,
 (select count(*) from public.ks_live_checkout_requests r where r.checkout_session_id is not null and not exists(select 1 from public.ks_payment_receipts p where p.checkout_session_id=r.checkout_session_id)) as bound_without_receipt,
 (select enabled from ks_auto_execution_gateway.control where singleton) as automatic_enabled,
 (select enabled_until>clock_timestamp() from ks_auto_execution_gateway.control where singleton) as automatic_window_active,
 (select count(*) from ks_auto_execution_gateway.dispatch_policy where enabled and valid_until>clock_timestamp()) as active_policy_count,
 (select enabled from ks_live_execution_gateway.execution_control where singleton) as manual_operator_enabled,
 (select encode(sha256(convert_to(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),'UTF8')),'hex')) as attempt_guard_hash;
