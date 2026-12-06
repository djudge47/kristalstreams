-- LOCAL REHEARSAL ONLY. Narrow, claim-bound gateway for existing durable store.
-- No LOGIN, real transport, scheduler, or production deployment.
create function ks_auto_execution_gateway.invoke_claim(p_claim_id uuid,p_operation text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype; ledger ks_auto_execution_gateway.dispatch_ledger%rowtype;
 d public.ks_live_reseller_dispatches%rowtype;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if current_setting('transaction_isolation')<>'read committed' or p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>18000 then raise exception 'invalid_automatic_gateway_request';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim_id for update;
 if not found then raise exception 'automatic_claim_required';end if;
 if p_operation='reserve' then
  perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp() for share;
  if not found then raise exception 'automatic_gateway_locked';end if;
  if (p_args->>'p_owner')::uuid is distinct from c.owner_id or p_args->>'p_session' is distinct from c.checkout_session_id or p_args->>'p_intent' is distinct from c.payment_intent_id then raise exception 'automatic_claim_binding_required';end if;
  select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_args->>'p_reseller' for share;
  if not found or cfg.enabled is distinct from true or cfg.valid_until<=clock_timestamp() or cfg.package_id is distinct from p_args->>'p_package'
  or cfg.package_fingerprint is distinct from p_args->>'p_fingerprint' or (p_args->>'p_months')::integer is distinct from 1
  or (p_args->>'p_connections')::integer is distinct from 1 or (p_args->>'p_cost')::bigint not between 1 and cfg.max_order_units
  or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=cfg.sponsor_id)
  then raise exception 'automatic_policy_binding_required';end if;
  return to_jsonb(public.ks_reserve_live_provisioning((p_args->>'p_attempt')::uuid,c.owner_id,c.checkout_session_id,c.payment_intent_id,p_args->>'p_digest',p_args->>'p_reseller',p_args->>'p_package',1,1,(p_args->>'p_cost')::bigint,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),p_args->>'p_fingerprint',p_args->'p_envelope',p_args->>'p_username_hash'));
 end if;
 select * into a from public.ks_live_provisioning_attempts where checkout_session_id=c.checkout_session_id and payment_intent_id=c.payment_intent_id and user_id=c.owner_id;
 if not found then raise exception 'automatic_attempt_required';end if;
 if p_operation='load' then
  if (p_args->>'p_attempt')::uuid is distinct from a.attempt_id or (p_args->>'p_owner')::uuid is distinct from c.owner_id then raise exception 'automatic_attempt_binding_required';end if;
  return public.ks_load_live_provisioning(a.attempt_id,c.owner_id);
 end if;
 select * into ledger from ks_auto_execution_gateway.dispatch_ledger where claim_id=p_claim_id and attempt_id=a.attempt_id;
 if not found then raise exception 'automatic_dispatch_ledger_required';end if;
 if p_operation='check_dispatch' then
  -- Final gate just before provider transport. No new permission or retry.
  select * into d from public.ks_live_reseller_dispatches where attempt_id=a.attempt_id;
  if not found or a.state<>'dispatching' or d.approval_hash<>ledger.approval_hash or d.approval_expires_at<=clock_timestamp() then return 'false'::jsonb;end if;
  return to_jsonb(exists(select 1 from ks_auto_execution_gateway.control k,ks_auto_execution_gateway.dispatch_policy p,ks_live_execution_gateway.execution_control e,auth.users u
   where k.singleton and k.enabled and k.enabled_until>clock_timestamp() and p.reseller_id=a.reseller_id and p.enabled and p.valid_until>clock_timestamp()
   and p.revision=ledger.policy_revision and p.sponsor_id=ledger.sponsor_id and e.singleton and e.operator_id=p.sponsor_id
   and u.id=p.sponsor_id and u.email_confirmed_at is not null and u.is_anonymous is false and (u.banned_until is null or u.banned_until<=clock_timestamp())));
 end if;
 -- After uncertain dispatch or provider success, allow only claim-bound
 -- reconciliation/recording even when new spending is switched off.
 if p_operation='complete' then
  if (p_args->>'p_attempt_id')::uuid is distinct from a.attempt_id or (p_args->>'p_claim_token')::uuid is distinct from a.claim_token or (p_args->>'p_owner')::uuid is distinct from c.owner_id then raise exception 'automatic_attempt_binding_required';end if;
  return public.ks_commit_live_paid_setup(a.attempt_id,a.claim_token,p_args->>'p_username');
 end if;
 if (p_args->>'p_attempt')::uuid is distinct from a.attempt_id or (p_args->>'p_claim')::uuid is distinct from a.claim_token or (p_args->>'p_owner')::uuid is distinct from c.owner_id then raise exception 'automatic_attempt_binding_required';end if;
 if p_operation='verify' then
  return to_jsonb(public.ks_verify_live_provisioning(a.attempt_id,a.claim_token,c.owner_id,p_args->>'p_line',p_args->>'p_reseller',p_args->>'p_package',(p_args->>'p_connections')::integer,array(select x::integer from jsonb_array_elements_text(p_args->'p_bouquets') x),(p_args->>'p_expires')::timestamptz));
 elsif p_operation='uncertain' then
  return to_jsonb(public.ks_uncertain_live_provisioning(a.attempt_id,a.claim_token,c.owner_id));
 end if;
 raise exception using errcode='42501',message='unsupported_automatic_gateway_operation';
end $$;
revoke all on function ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb) to ks_auto_order_worker;
