-- Inactive exact saved order reservation. No execution grant or storage guard replacement.
create function ks_saved_execution_gateway.reserve_saved_candidate(
 p_actor uuid,p_auth_session uuid,p_exp bigint,p_policy uuid,p_consent_hash text,
 p_attempt uuid,p_reseller text,p_balance bigint,p_evidence timestamptz,p_expiry timestamptz,
 p_bouquets integer[],p_envelope jsonb,p_username_hash text
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_owner constant uuid:='8406dc70-5e46-4202-ada6-05dd2a77aa59';
 v_request constant uuid:='bd67fcaa-e2f3-42d8-916e-19fd41bc57bf';
 v_origin constant text:='https://kristalstreams-gpcoviht9-djudge47-7683s-projects.vercel.app';
 v_fingerprint constant text:='f1cec4c8581d4e741450f3e1fe57160807cf8ee31e8c0f8db41efcff8bcbb326';
 v_start timestamptz:=clock_timestamp();v_hash text;v_session text;v_intent text;v_claim uuid;v_result jsonb;
begin
 if session_user<>'ks_saved_order_worker' then raise exception using errcode='42501',message='saved_execution_direct_worker_required';end if;
 perform ks_saved_execution_gateway.assert_admin_session(p_actor,p_auth_session,p_exp);
 if p_policy is null or p_attempt is null or p_consent_hash is null or p_consent_hash !~ '^[a-f0-9]{64}$'
 or p_reseller is null or p_reseller !~ '^[1-9][0-9]{0,14}$' or p_balance is null or p_balance<1000000 or p_balance>1000000000000
 or p_evidence is null or p_evidence>v_start or p_evidence<v_start-interval '30 seconds'
 or p_expiry is null or p_expiry<=v_start or p_expiry>v_start+interval '2 minutes' or p_expiry>to_timestamp(p_exp)
 or p_bouquets is null or cardinality(p_bouquets)<>110 or (select count(distinct x) from unnest(p_bouquets) x)<>110
 or p_envelope is null or jsonb_typeof(p_envelope)<>'object' or p_username_hash is null or p_username_hash !~ '^[a-f0-9]{64}$'
 then raise exception 'saved_reservation_scope_required';end if;
 perform 1 from public.profiles where id=v_owner and subscription_status='inactive' and active_connections=0 and subscription_expires_at is null for update;
 if not found then raise exception 'saved_customer_required';end if;
 select r.checkout_session_id,r.payment_intent_id into strict v_session,v_intent
 from public.ks_checkout_requests k join public.ks_payment_receipts r on r.checkout_session_id=k.checkout_session_id and r.user_id=k.user_id
 join public.ks_paid_order_routes t on t.checkout_session_id=r.checkout_session_id and t.user_id=r.user_id and t.payment_intent_id=r.payment_intent_id
 join public.ks_setup_purchase_intents i on i.checkout_session_id=r.checkout_session_id and i.user_id=r.user_id
 join public.ks_setup_order_queue q on q.checkout_session_id=r.checkout_session_id and q.user_id=r.user_id and q.payment_intent_id=r.payment_intent_id
 where k.user_id=v_owner and k.request_id=v_request and k.return_origin=v_origin and k.kind='new_service' and k.binding_version=1 and not k.livemode
 and r.checkout_session_id~'^cs_test_[A-Za-z0-9]+$' and not r.livemode and not r.activated and r.expires_at is null
 and r.tier='bronze' and r.connections=1 and r.duration_days=30 and r.amount_cents=2000 and r.currency='usd'
 and t.livemode=false and t.request_kind='new_service' and t.destination='new_service_review' and t.reason='new_service_requested'
 and i.kind='new_service' and i.new_service_attested and i.source='authenticated_checkout' and q.fulfillment_status='awaiting_activation';
 if public.ks_assert_preview_new_customer(v_owner) is distinct from true or exists(select 1 from public.ks_crm_portal_links where user_id=v_owner) then raise exception 'saved_customer_required';end if;
 if exists(select 1 from ks_recovery_review_private.saved_order_review_authorizations where user_id=v_owner or checkout_session_id=v_session)
 or exists(select 1 from public.ks_setup_review_claims where user_id=v_owner or checkout_session_id=v_session)
 or exists(select 1 from public.ks_preview_provisioning_attempts where user_id=v_owner or checkout_session_id=v_session)
 then raise exception 'saved_order_already_reserved_review_required';end if;
 v_hash:=encode(extensions.digest('ks-saved-policy-v1:'||p_policy::text||':'||p_consent_hash||':'||p_attempt::text,'sha256'),'hex');
 insert into public.ks_setup_review_policies(policy_id,environment,reseller_id,mode,policy_hash,starts_at,expires_at,per_order_units,daily_limit_units,min_reserve_units)
 values(p_policy,'preview',p_reseller,'review-only',v_hash,v_start,p_expiry,1000000,1000000,0);
 insert into public.ks_setup_review_packages(policy_id,tier,connections,package_id,package_fingerprint,max_cost_units)
 values(p_policy,'bronze',1,'2',v_fingerprint,1000000);
 -- Existing inactive authorization trigger intentionally blocks this operation.
 insert into ks_recovery_review_private.saved_order_review_authorizations(policy_id,checkout_session_id,user_id,payment_intent_id,request_id,return_origin,approver_id,approval_hash,reseller_id,package_id,package_fingerprint,approved_at,expires_at)
 values(p_policy,v_session,v_owner,v_intent,v_request,v_origin,p_actor,p_consent_hash,p_reseller,'2',v_fingerprint,v_start,p_expiry);
 v_result:=public.ks_reserve_setup_review(v_session,v_owner,p_policy,v_hash,'preview',p_reseller,'2',v_fingerprint,1000000,p_balance,(v_start at time zone 'UTC')::date,p_evidence,p_consent_hash);
 if v_result->>'state' is distinct from 'reserved_for_review' or v_result->>'may_dispatch' is distinct from 'false' or v_result->>'replayed' is distinct from 'false' then raise exception 'saved_reservation_failed';end if;
 v_claim:=(v_result->>'claim_id')::uuid;
 v_result:=ks_saved_execution_gateway.prepare_saved(p_actor,p_auth_session,p_exp,v_claim,p_consent_hash,p_attempt,p_bouquets,p_envelope,p_username_hash);
 if v_result->>'state' is distinct from 'reserved' or v_result->>'attemptId' is distinct from p_attempt::text or v_result->>'mayDispatch' is distinct from 'false' then raise exception 'saved_preparation_failed';end if;
 return jsonb_build_object('claimId',v_claim,'attemptId',p_attempt,'state','reserved','mayDispatch',false);
end;$fn$;
revoke all on function ks_saved_execution_gateway.reserve_saved_candidate(uuid,uuid,bigint,uuid,text,uuid,text,bigint,timestamptz,timestamptz,integer[],jsonb,text) from public,anon,authenticated,service_role,authenticator,ks_saved_order_worker;
