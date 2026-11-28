-- REVIEW DRAFT ONLY. No migration, no role grant, no route or provider transport.
-- Requires separately authorized exact saved-order policy and installation of reviewed
-- deferred handoff/completion constraints before any future execution. All three
-- inactive storage guards remain installed; this draft deliberately cannot dispatch.
create function ks_saved_execution_gateway.assert_saved_attempt_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_claim uuid,p_attempt uuid,p_consent_hash text
) returns public.ks_preview_provisioning_attempts
language plpgsql security invoker set search_path='' as $fn$
declare a public.ks_preview_provisioning_attempts%rowtype;
begin
 if session_user <> 'ks_saved_order_worker' then raise exception using errcode='42501',message='saved_execution_direct_worker_required';end if;
 perform ks_saved_execution_gateway.assert_admin_session(p_actor,p_auth_session,p_exp);
 if p_claim is null or p_attempt is null or p_consent_hash is null or p_consent_hash !~ '^[a-f0-9]{64}$' then raise exception using errcode='42501',message='saved_candidate_scope_required';end if;
 select a0.* into a from public.ks_preview_provisioning_attempts a0
 join public.ks_setup_review_claims c on c.claim_id=p_claim and c.user_id=a0.user_id and c.checkout_session_id=a0.checkout_session_id and c.payment_intent_id=a0.payment_intent_id and c.reseller_id=a0.reseller_id and c.package_id=a0.package_id
 join ks_recovery_review_private.saved_order_review_authorizations s on s.policy_id=c.policy_id and s.user_id=c.user_id and s.checkout_session_id=c.checkout_session_id and s.payment_intent_id=c.payment_intent_id and s.reseller_id=c.reseller_id and s.package_id=c.package_id and s.package_fingerprint=c.package_fingerprint
 join public.ks_checkout_requests k on k.checkout_session_id=a0.checkout_session_id and k.user_id=a0.user_id
 join public.ks_payment_receipts r on r.checkout_session_id=a0.checkout_session_id and r.user_id=a0.user_id and r.payment_intent_id=a0.payment_intent_id
 join public.ks_paid_order_routes rt on rt.checkout_session_id=a0.checkout_session_id and rt.user_id=a0.user_id and rt.payment_intent_id=a0.payment_intent_id
 where a0.attempt_id=p_attempt and a0.user_id='8406dc70-5e46-4202-ada6-05dd2a77aa59'::uuid
 and k.request_id='bd67fcaa-e2f3-42d8-916e-19fd41bc57bf'::uuid and s.request_id=k.request_id
 and k.return_origin='https://kristalstreams-gpcoviht9-djudge47-7683s-projects.vercel.app' and s.return_origin=k.return_origin
 and k.kind='new_service' and k.livemode=false and k.binding_version=1
 and r.livemode=false and not r.activated and r.expires_at is null and r.tier='bronze' and r.connections=1 and r.amount_cents=2000 and r.duration_days=30 and r.currency='usd'
 and rt.livemode=false and rt.request_kind='new_service' and rt.destination='new_service_review' and rt.reason='new_service_requested'
 and c.environment='preview' and c.package_id='2' and c.cost_units=1000000 and c.package_fingerprint='f1cec4c8581d4e741450f3e1fe57160807cf8ee31e8c0f8db41efcff8bcbb326'
 and a0.package_months=1 and a0.connections=1 and a0.expected_credits=1 and cardinality(a0.bouquet_ids)=110
 and s.approver_id=p_actor and s.approval_hash=p_consent_hash
 and a0.binding_hash=ks_recovery_review_private.ks_saved_canonical_binding(c.claim_id);
 if not found then raise exception using errcode='42501',message='saved_candidate_scope_required';end if;
 return a;
end;$fn$;
revoke all on function ks_saved_execution_gateway.assert_saved_attempt_candidate(uuid,uuid,bigint,uuid,uuid,text) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;

create function ks_saved_execution_gateway.load_saved_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_claim uuid,p_attempt uuid,p_consent_hash text
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a public.ks_preview_provisioning_attempts%rowtype;
begin
 a:=ks_saved_execution_gateway.assert_saved_attempt_candidate(p_actor,p_auth_session,p_exp,p_claim,p_attempt,p_consent_hash);
 -- Internal storage adapter only. Never serialize this result to a browser or log.
 return to_jsonb(a);
end;$fn$;
revoke all on function ks_saved_execution_gateway.load_saved_candidate(uuid,uuid,bigint,uuid,uuid,text) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;

create function ks_saved_execution_gateway.handoff_saved_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_claim uuid,p_attempt uuid,p_consent_hash text,
 p_approval uuid,p_fresh_approval_hash text,p_balance bigint,p_evidence timestamptz,p_expiry timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a public.ks_preview_provisioning_attempts%rowtype; h text; result jsonb;
begin
 a:=ks_saved_execution_gateway.assert_saved_attempt_candidate(p_actor,p_auth_session,p_exp,p_claim,p_attempt,p_consent_hash);
 if p_approval is null or p_fresh_approval_hash is null or p_fresh_approval_hash !~ '^[a-f0-9]{64}$'
 or p_balance is null or p_balance<1000000 or p_evidence is null or p_expiry is null
 or p_evidence>clock_timestamp() or p_evidence<clock_timestamp()-interval '30 seconds'
 or p_expiry<=clock_timestamp() or p_expiry>clock_timestamp()+interval '2 minutes'
 then raise exception 'saved_fresh_approval_required';end if;
 perform ks_recovery_review_private.ks_saved_lock_order(p_claim,p_attempt);
 -- Server must first validate the signed fresh approval AND original consent.
 -- Bind both digests, the claim and attempt to the immutable approval journal.
 h:=encode(extensions.digest('ks-saved-handoff-v1:'||p_consent_hash||':'||p_fresh_approval_hash||':'||p_claim::text||':'||p_attempt::text,'sha256'),'hex');
 perform ks_recovery_review_private.ks_saved_capture_approval(p_approval,p_claim,p_attempt,p_actor,h,p_balance,p_evidence,p_expiry,'new_line');
 result:=ks_recovery_review_private.ks_saved_transfer(p_approval,a.claim_token);
 -- No operational permission. Any future activation must review exact fresh
 -- handoff state, guard replacements, authorization expiry, and dispatch semantics.
 return result||jsonb_build_object('may_dispatch',false,'candidate_only',true);
end;$fn$;
revoke all on function ks_saved_execution_gateway.handoff_saved_candidate(uuid,uuid,bigint,uuid,uuid,text,uuid,text,bigint,timestamptz,timestamptz) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;

create function ks_saved_execution_gateway.record_saved_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_claim uuid,p_attempt uuid,p_consent_hash text,
 p_line text,p_reseller text,p_package text,p_username_hash text,p_connections integer,p_bouquets integer[],p_expiry timestamptz
) returns boolean language plpgsql security definer set search_path='' as $fn$
declare a public.ks_preview_provisioning_attempts%rowtype;
begin
 a:=ks_saved_execution_gateway.assert_saved_attempt_candidate(p_actor,p_auth_session,p_exp,p_claim,p_attempt,p_consent_hash);
 perform ks_recovery_review_private.ks_saved_lock_order(p_claim,p_attempt);
 if not exists(select 1 from ks_recovery_review_private.ks_saved_reservation_handoffs h where h.claim_id=p_claim and h.attempt_id=p_attempt and h.user_id=a.user_id)
 then raise exception 'saved_handoff_required';end if;
 return public.ks_record_preview_provider_result(p_attempt,a.claim_token,p_line,p_reseller,p_package,p_username_hash,p_connections,p_bouquets,p_expiry);
end;$fn$;
revoke all on function ks_saved_execution_gateway.record_saved_candidate(uuid,uuid,bigint,uuid,uuid,text,text,text,text,text,integer,integer[],timestamptz) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;

create function ks_saved_execution_gateway.reconcile_saved_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_claim uuid,p_attempt uuid,p_consent_hash text
) returns boolean language plpgsql security definer set search_path='' as $fn$
declare a public.ks_preview_provisioning_attempts%rowtype;
begin
 a:=ks_saved_execution_gateway.assert_saved_attempt_candidate(p_actor,p_auth_session,p_exp,p_claim,p_attempt,p_consent_hash);
 perform ks_recovery_review_private.ks_saved_lock_order(p_claim,p_attempt);
 if not exists(select 1 from ks_recovery_review_private.ks_saved_reservation_handoffs h where h.claim_id=p_claim and h.attempt_id=p_attempt and h.user_id=a.user_id)
 then raise exception 'saved_handoff_required';end if;
 return public.ks_reconcile_preview_provisioning(p_attempt,a.claim_token);
end;$fn$;
revoke all on function ks_saved_execution_gateway.reconcile_saved_candidate(uuid,uuid,bigint,uuid,uuid,text) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;

create function ks_saved_execution_gateway.complete_saved_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_claim uuid,p_attempt uuid,p_consent_hash text,p_username text
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a public.ks_preview_provisioning_attempts%rowtype;
begin
 a:=ks_saved_execution_gateway.assert_saved_attempt_candidate(p_actor,p_auth_session,p_exp,p_claim,p_attempt,p_consent_hash);
 return ks_recovery_review_private.complete_saved_order(p_claim,p_attempt,a.claim_token,a.user_id,p_username);
end;$fn$;
revoke all on function ks_saved_execution_gateway.complete_saved_candidate(uuid,uuid,bigint,uuid,uuid,text,text) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;
