-- Locked candidate only. Do not apply before native rehearsal. Existing table must be empty.
alter table public.ks_live_provisioning_attempts add column package_fingerprint text not null check(package_fingerprint ~ '^[a-f0-9]{64}$');
create function public.ks_reserve_live_provisioning(p_attempt uuid,p_owner uuid,p_session text,p_intent text,p_digest text,p_reseller text,p_package text,p_months integer,p_connections integer,p_cost bigint,p_bouquets integer[],p_fingerprint text,p_envelope jsonb,p_username_hash text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare r public.ks_payment_receipts%rowtype;
begin
 perform 1 from public.profiles where id=p_owner for update;
 if not found then raise exception 'customer_profile_required';end if;
 select * into r from public.ks_payment_receipts where checkout_session_id=p_session for update;
 if not found or r.user_id is distinct from p_owner or r.payment_intent_id is distinct from p_intent then raise exception 'verified_live_receipt_required';end if;
 insert into public.ks_live_provisioning_attempts(attempt_id,user_id,checkout_session_id,payment_intent_id,binding_hash,reseller_id,package_id,package_months,connections,credit_cost_units,bouquet_ids,package_fingerprint,login_envelope,username_hash)
 values(p_attempt,p_owner,p_session,p_intent,p_digest,p_reseller,p_package,p_months,p_connections,p_cost,p_bouquets,p_fingerprint,p_envelope,p_username_hash);
 return true;
end $$;
create function public.ks_load_live_provisioning(p_attempt uuid,p_owner uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('attemptId',a.attempt_id,'ownerId',a.user_id,'sessionId',a.checkout_session_id,'paymentIntentId',a.payment_intent_id,'reviewDigest',a.binding_hash,'claimToken',a.claim_token,'state',a.state,'usernameHash',a.username_hash,'envelope',a.login_envelope,'providerLineId',a.provider_line_id,'providerExpiresAt',a.provider_expires_at,
 'savedReview',jsonb_build_object('sessionId',a.checkout_session_id,'ownerId',a.user_id,'paymentIntentId',a.payment_intent_id,'tier',r.tier,'amountCents',r.amount_cents,'resellerId',a.reseller_id,'packageId',a.package_id,'packageMonths',a.package_months,'connections',a.connections,'bouquetIds',a.bouquet_ids,'packageFingerprint',a.package_fingerprint,'creditCostUnits',a.credit_cost_units::text))
 from public.ks_live_provisioning_attempts a join public.ks_payment_receipts r on r.checkout_session_id=a.checkout_session_id and r.user_id=a.user_id and r.payment_intent_id=a.payment_intent_id and r.livemode
 where a.attempt_id=p_attempt and a.user_id=p_owner
$$;
create function public.ks_begin_live_provisioning(p_attempt uuid,p_claim uuid,p_owner uuid,p_digest text,p_approver uuid,p_approval_hash text,p_expires_at timestamptz,p_cost bigint,p_balance bigint) returns boolean
language plpgsql security invoker set search_path='' as $$
declare a public.ks_live_provisioning_attempts%rowtype; route jsonb;
begin
 perform 1 from public.profiles where id=p_owner for update;
 if not found then raise exception 'customer_profile_required';end if;
 perform 1 from public.ks_payment_receipts r join public.ks_live_provisioning_attempts s on s.checkout_session_id=r.checkout_session_id where s.attempt_id=p_attempt and s.user_id=p_owner for update of r;
 if not found then raise exception 'verified_live_receipt_required';end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt and user_id=p_owner for update;
 if not found or a.claim_token is distinct from p_claim or a.binding_hash is distinct from p_digest or a.credit_cost_units is distinct from p_cost or a.state is distinct from 'reserved' then return false;end if;
 route:=public.ks_paid_order_route_candidate(a.checkout_session_id);
 if route->>'destination' is distinct from 'new_service_review' or route->>'reason' is distinct from 'new_service_requested' or route->>'user_id' is distinct from p_owner::text or public.ks_assert_preview_new_customer(p_owner) is distinct from true then raise exception 'live_order_requires_review';end if;
 if not exists(select 1 from auth.users where id=p_approver and email_confirmed_at is not null and is_anonymous is false) then raise exception 'confirmed_approver_required';end if;
 insert into public.ks_live_reseller_dispatches(reseller_id,attempt_id,approver_id,approval_hash,approval_expires_at,credit_cost_units,balance_units)
 values(a.reseller_id,a.attempt_id,p_approver,p_approval_hash,p_expires_at,p_cost,p_balance);
 update public.ks_live_provisioning_attempts set state='dispatching' where attempt_id=p_attempt;
 return true;
end $$;
create function public.ks_verify_live_provisioning(p_attempt uuid,p_claim uuid,p_owner uuid,p_line text,p_reseller text,p_package text,p_connections integer,p_bouquets integer[],p_expires timestamptz) returns boolean
language plpgsql security invoker set search_path='' as $$
declare a public.ks_live_provisioning_attempts%rowtype;
begin
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt and user_id=p_owner for update;
 if not found or a.claim_token is distinct from p_claim or a.state is distinct from 'dispatching' or a.reseller_id is distinct from p_reseller or a.package_id is distinct from p_package or a.connections is distinct from p_connections or a.bouquet_ids is distinct from p_bouquets then return false;end if;
 update public.ks_live_provisioning_attempts set state='provider_verified',provider_line_id=p_line,provider_expires_at=p_expires where attempt_id=p_attempt;
 return true;
end $$;
create function public.ks_uncertain_live_provisioning(p_attempt uuid,p_claim uuid,p_owner uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 update public.ks_live_provisioning_attempts set state='reconciliation_required' where attempt_id=p_attempt and user_id=p_owner and claim_token=p_claim and state='dispatching';
 return found;
end $$;
revoke all on function public.ks_reserve_live_provisioning(uuid,uuid,text,text,text,text,text,integer,integer,bigint,integer[],text,jsonb,text),public.ks_load_live_provisioning(uuid,uuid),public.ks_begin_live_provisioning(uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,bigint),public.ks_verify_live_provisioning(uuid,uuid,uuid,text,text,text,integer,integer[],timestamptz),public.ks_uncertain_live_provisioning(uuid,uuid,uuid) from public,anon,authenticated,service_role,ks_saved_order_worker;
