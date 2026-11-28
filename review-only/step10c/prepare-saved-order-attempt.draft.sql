-- STAGED DESIGN ONLY. Not installed. No authorization or execution grants.
-- Private trusted worker entry point, never browser-callable. External settlement,
-- signed administrator consent, and package/bouquet provenance must be verified
-- by the separately reviewed server before calling. No provider write or dispatch.
begin;
create function ks_recovery_review_private.prepare_saved_order_attempt(
 p_claim uuid,p_owner uuid,p_approver uuid,p_approval_hash text,p_attempt uuid,
 p_bouquets integer[],p_envelope jsonb,p_username_hash text
) returns jsonb language plpgsql security invoker set search_path='' as $prepare$
declare
 c public.ks_setup_review_claims%rowtype;
 r public.ks_payment_receipts%rowtype;
 q public.ks_setup_order_queue%rowtype;
 scope ks_recovery_review_private.saved_order_review_authorizations%rowtype;
 pol public.ks_setup_review_policies%rowtype;
 a public.ks_preview_provisioning_attempts%rowtype;
 b public.ks_setup_review_budgets%rowtype;
 expected text; queued jsonb; reserved jsonb;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_claim is null or p_owner is null
 or p_approver is null or p_attempt is null or p_approval_hash is null
 or p_approval_hash !~ '^[a-f0-9]{64}$' or p_username_hash is null
 or p_username_hash !~ '^[a-f0-9]{64}$' then raise exception 'saved_attempt_scope_required'; end if;
 select * into c from public.ks_setup_review_claims where claim_id=p_claim;
 if not found or c.user_id is distinct from p_owner then raise exception 'saved_attempt_scope_required'; end if;
 -- Match the existing handoff lock order.
 perform 1 from public.profiles where id=p_owner and subscription_status='inactive'
 and active_connections=0 and subscription_expires_at is null for update;
 if not found then raise exception 'saved_attempt_customer_required';end if;
 select * into strict r from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id for update;
 select * into strict q from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id for update;
 select * into strict c from public.ks_setup_review_claims where claim_id=p_claim for update;
 select * into strict pol from public.ks_setup_review_policies where policy_id=c.policy_id for share;
 select * into scope from ks_recovery_review_private.saved_order_review_authorizations where policy_id=c.policy_id for share;
 if not found or (scope.user_id,scope.approver_id,scope.approval_hash,scope.checkout_session_id,scope.payment_intent_id,scope.reseller_id,scope.package_id,scope.package_fingerprint)
 is distinct from (p_owner,p_approver,p_approval_hash,c.checkout_session_id,c.payment_intent_id,c.reseller_id,c.package_id,c.package_fingerprint)
 or scope.approved_at is distinct from pol.starts_at or scope.expires_at is distinct from pol.expires_at
 or pol.revoked_at is not null or pol.starts_at>clock_timestamp() or pol.expires_at<=clock_timestamp()
 or c.environment<>'preview' or c.state<>'reserved_for_review' or c.cost_units<>1000000
 or c.utc_day is distinct from (clock_timestamp() at time zone 'UTC')::date
 or r.livemode or r.activated or r.expires_at is not null
 or (r.user_id,r.payment_intent_id,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 is distinct from (p_owner,c.payment_intent_id,'bronze'::text,1,30,2000,'usd'::text)
 or (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 or q.fulfillment_status<>'awaiting_activation'
 or not exists(select 1 from auth.users u where u.id=p_approver and u.id<>p_owner
  and lower(btrim(u.email))='djudge47@gmail.com' and u.email_confirmed_at is not null and u.is_anonymous is false)
 or not exists(select 1 from public.ks_paid_order_routes t where t.checkout_session_id=c.checkout_session_id
  and t.user_id=p_owner and t.payment_intent_id=c.payment_intent_id and t.livemode is false
  and t.request_kind='new_service' and t.destination='new_service_review' and t.reason='new_service_requested')
 or exists(select 1 from public.ks_crm_portal_links l where l.user_id=p_owner)
 then raise exception 'saved_attempt_scope_required';end if;
 if public.ks_assert_preview_new_customer(p_owner) is distinct from true then raise exception 'saved_attempt_customer_required';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||c.reseller_id,0))
 then raise exception 'reseller_reservation_busy';end if;
 if not exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id=c.reseller_id and claim_id=c.claim_id)
 then raise exception 'saved_attempt_review_slot_required';end if;
 select * into b from public.ks_setup_review_budgets where reseller_id=c.reseller_id and utc_day=c.utc_day for update;
 if not found or b.reserved_units<c.cost_units or b.spent_units+b.reserved_units>least(b.daily_limit_units,pol.daily_limit_units)
 then raise exception 'saved_attempt_budget_required';end if;
 if exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=c.reseller_id)
 or exists(select 1 from public.ks_preview_provisioning_attempts a0 where
  (a0.reseller_id=c.reseller_id or a0.user_id=p_owner or a0.checkout_session_id=c.checkout_session_id)
  and a0.attempt_id<>p_attempt and a0.state in ('reserved','dispatching','provider_verified','reconciliation_required','credentials_ready'))
 then raise exception 'saved_attempt_conflict';end if;
 expected:=encode(extensions.digest(
 '{"sessionId":'||to_json(r.checkout_session_id)::text||',"ownerId":'||to_json(c.user_id::text)::text
 ||',"intentId":'||to_json(c.payment_intent_id)::text||',"tier":'||to_json(r.tier)::text
 ||',"connections":'||r.connections::text||',"amountCents":'||r.amount_cents::text
 ||',"resellerId":'||to_json(c.reseller_id)::text||',"packageFingerprint":'||to_json(c.package_fingerprint)::text||'}','sha256'),'hex');
 select * into a from public.ks_preview_provisioning_attempts where attempt_id=p_attempt;
 if found and (a.user_id,a.checkout_session_id,a.payment_intent_id,a.state,a.binding_hash,a.login_envelope,a.username_hash,a.bouquet_ids)
 is distinct from (p_owner,c.checkout_session_id,c.payment_intent_id,'reserved'::text,expected,p_envelope,p_username_hash,p_bouquets)
 then raise exception 'saved_attempt_binding_changed';end if;
 -- The legacy queue is created only within the same transaction as the exact
 -- reserved attempt. Any error rolls both changes back. Existing receipt/route
 -- is never rewritten. This is preparation only, not dispatch authorization.
 queued:=public.ks_queue_preview_paid_order(c.checkout_session_id,p_owner);
 if queued->>'ok' is distinct from 'true' or queued->>'order_status' is distinct from 'awaiting_activation'
 or queued->>'test_mode' is distinct from 'true' or queued->>'provider_activated' is distinct from 'false'
 then raise exception 'saved_attempt_queue_required';end if;
 reserved:=public.ks_reserve_preview_provisioning(p_attempt,c.checkout_session_id,p_owner,expected,c.reseller_id,
 c.package_id,1,1,1::numeric,p_bouquets,p_envelope,p_username_hash,true);
 if reserved->>'attemptId' is distinct from p_attempt::text or reserved->>'state' is distinct from 'reserved'
 or jsonb_typeof(reserved->'fresh') is distinct from 'boolean'
 then raise exception 'saved_attempt_result_mismatch';end if;
 if pol.expires_at<=clock_timestamp() or c.utc_day is distinct from (clock_timestamp() at time zone 'UTC')::date
 then raise exception 'saved_attempt_scope_expired';end if;
 return jsonb_build_object('state','reserved','attemptId',p_attempt,'replayed',not (reserved->>'fresh')::boolean,'mayDispatch',false);
end; $prepare$;
revoke all on function ks_recovery_review_private.prepare_saved_order_attempt(uuid,uuid,uuid,text,uuid,integer[],jsonb,text) from public,anon,authenticated,service_role;
commit;
