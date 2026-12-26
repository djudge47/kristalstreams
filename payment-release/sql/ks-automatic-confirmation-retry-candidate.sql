-- Candidate only; never apply until reviewed and released with matching worker.
-- Retains existing gateway function and exact grants; production control is unchanged.
alter table ks_auto_execution_gateway.claims add column if not exists notification_retry_claimed_at timestamptz;
CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.claim_next()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q public.ks_setup_order_queue%rowtype; c ks_auto_execution_gateway.claims%rowtype;
begin
 if session_user <> 'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required'; end if;
 if current_setting('transaction_isolation') <> 'read committed' then raise exception 'automatic_worker_isolation_required'; end if;
 perform 1 from ks_auto_execution_gateway.control
 where singleton and enabled and enabled_until>clock_timestamp() for share;
 if not found then return jsonb_build_object('state','locked');end if;
 select x.* into q from public.ks_setup_order_queue x
 join public.ks_payment_receipts r on r.checkout_session_id=x.checkout_session_id
 join public.ks_setup_purchase_intents i on i.checkout_session_id=x.checkout_session_id
 where x.livemode is true and x.fulfillment_status='awaiting_activation'
 and x.currency='usd' and (
   (x.tier='bronze' and x.connections=1 and x.duration_days=30 and x.amount_cents=2000
     and not ks_auto_execution_gateway.has_public_checkout_hold(x.checkout_session_id)
     and exists(select 1 from ks_auto_execution_gateway.dispatch_policy p where p.scope='designated_bronze_v1' and p.enabled and p.valid_until>clock_timestamp()))
   or exists(select 1 from ks_auto_execution_gateway.public_catalog_order(x.checkout_session_id) p
     where (p.owner_id,p.tier,p.connections,p.duration_days,p.price_cents)=(x.user_id,x.tier,x.connections,x.duration_days,x.amount_cents))
 )
 and x.checkout_session_id ~ '^cs_live_[A-Za-z0-9]+$' and x.payment_intent_id ~ '^pi_[A-Za-z0-9]+$'
 and r.livemode is true and r.activated is false and r.expires_at is null
 and r.payment_intent_id=x.payment_intent_id and r.user_id=x.user_id and r.tier=x.tier
 and r.connections=x.connections and r.duration_days=x.duration_days
 and r.amount_cents=x.amount_cents and r.currency=x.currency
 and i.user_id=x.user_id and i.kind='new_service' and i.new_service_attested is true
 and i.source='authenticated_checkout' and i.captured_at<=r.recorded_at
 and not exists(select 1 from public.ks_live_provisioning_attempts a where a.checkout_session_id=x.checkout_session_id or a.payment_intent_id=x.payment_intent_id)
 and not exists(select 1 from ks_auto_execution_gateway.claims a where a.checkout_session_id=x.checkout_session_id or a.payment_intent_id=x.payment_intent_id)
 order by x.queued_at,x.checkout_session_id limit 1 for update of x skip locked;
 if not found then
  -- Reuse only an existing completed automatic claim, never an activation claim.
  select ac.* into c
  from ks_auto_execution_gateway.claims ac
  join public.ks_live_confirmation_outbox o on o.checkout_session_id=ac.checkout_session_id and o.user_id=ac.owner_id
  join public.ks_setup_order_queue cq on cq.checkout_session_id=ac.checkout_session_id and cq.user_id=ac.owner_id and cq.payment_intent_id=ac.payment_intent_id
  join public.ks_payment_receipts cr on cr.checkout_session_id=ac.checkout_session_id and cr.user_id=ac.owner_id and cr.payment_intent_id=ac.payment_intent_id
  where cq.livemode and cq.fulfillment_status='setup_complete'
    and cr.livemode and not cr.activated and cr.expires_at is null
    and o.sent_at is null and o.provider_email_id is null
    and coalesce(o.first_attempt_at,o.created_at)<=clock_timestamp()-interval '5 minutes'
    and (o.first_attempt_at is null or o.first_attempt_at>clock_timestamp()-interval '23 hours')
    and (ac.notification_retry_claimed_at is null or ac.notification_retry_claimed_at<=clock_timestamp()-interval '5 minutes')
    and exists(select 1 from ks_auto_execution_gateway.dispatch_ledger l
       join public.ks_live_provisioning_attempts a using(attempt_id)
       where l.claim_id=ac.claim_id and a.checkout_session_id=ac.checkout_session_id
       and a.user_id=ac.owner_id and a.payment_intent_id=ac.payment_intent_id and a.state='credentials_ready')
  order by coalesce(ac.notification_retry_claimed_at,o.created_at),ac.checkout_session_id
  limit 1 for update of ac skip locked;
  if not found then return jsonb_build_object('state','no_order');end if;
  update ks_auto_execution_gateway.claims set notification_retry_claimed_at=clock_timestamp() where claim_id=c.claim_id;
  return jsonb_build_object('state','notification_retry','claimId',c.claim_id,'sessionId',c.checkout_session_id,'paymentIntentId',c.payment_intent_id,'ownerId',c.owner_id,'mayDispatch',false);
 end if;
 insert into ks_auto_execution_gateway.claims(checkout_session_id,payment_intent_id,owner_id)
 values(q.checkout_session_id,q.payment_intent_id,q.user_id) on conflict do nothing returning * into c;
 if not found then return jsonb_build_object('state','requires_review');end if;
 return jsonb_build_object('state','claimed_no_dispatch','claimId',c.claim_id,'sessionId',c.checkout_session_id,'paymentIntentId',c.payment_intent_id,'ownerId',c.owner_id,'mayDispatch',false);
end $function$;
