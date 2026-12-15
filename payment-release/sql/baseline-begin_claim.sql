CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.begin_claim(p_claim_id uuid, p_attempt_id uuid, p_attempt_token uuid, p_owner uuid, p_digest text, p_policy_revision uuid, p_approval_hash text, p_approval_expires timestamp with time zone, p_balance bigint, p_verified_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c ks_auto_execution_gateway.claims%rowtype; a public.ks_live_provisioning_attempts%rowtype;
 cfg ks_auto_execution_gateway.dispatch_policy%rowtype;
 t timestamptz; day_start timestamptz; used_units numeric; used_orders bigint;
begin
 if session_user <> 'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if current_setting('transaction_isolation') <> 'read committed' then return false;end if;
 perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp() for share;
 if not found then return false;end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim_id and owner_id=p_owner for update;
 if not found then return false;end if;
 -- Lock order matches the existing payment and completion functions.
 perform 1 from public.profiles where id=p_owner for update;
 if not found then return false;end if;
 perform 1 from public.ks_payment_receipts r join public.ks_setup_order_queue q using(checkout_session_id)
 where r.checkout_session_id=c.checkout_session_id and r.payment_intent_id=c.payment_intent_id
 and r.user_id=c.owner_id and r.livemode is true and r.activated is false and r.expires_at is null
 and r.tier='bronze' and r.connections=1 and r.duration_days=30 and r.amount_cents=2000 and r.currency='usd'
 and q.fulfillment_status='awaiting_activation'
 and (q.user_id,q.payment_intent_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
 is not distinct from (r.user_id,r.payment_intent_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
 for update of r;
 if not found then return false;end if;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=p_attempt_id and user_id=p_owner for update;
 if not found or a.checkout_session_id is distinct from c.checkout_session_id or a.payment_intent_id is distinct from c.payment_intent_id
 or a.claim_token is distinct from p_attempt_token or a.binding_hash is distinct from p_digest
 or a.state is distinct from 'reserved' or a.package_months<>1 or a.connections<>1 then return false;end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=a.reseller_id for update;
 if not found or cfg.enabled is distinct from true or cfg.revision is distinct from p_policy_revision
 or cfg.package_id is distinct from a.package_id or cfg.package_fingerprint is distinct from a.package_fingerprint then return false;end if;
 t:=clock_timestamp();
 if cfg.valid_until<=t or p_verified_at is null or p_verified_at>t or p_verified_at<t-interval '30 seconds'
 or p_approval_expires is null or p_approval_expires<=t or p_approval_expires>least(t+interval '2 minutes',cfg.valid_until)
 or p_approval_hash is null or p_approval_hash !~ '^[a-f0-9]{64}$'
 or p_balance is null or p_balance>1000000000000 or p_balance::numeric<a.credit_cost_units::numeric+cfg.min_reserve_units
 or a.credit_cost_units>cfg.max_order_units then return false;end if;
 if not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and operator_id=cfg.sponsor_id) then return false;end if;
 if not exists(select 1 from auth.users where id=cfg.sponsor_id and email_confirmed_at is not null and is_anonymous is false and (banned_until is null or banned_until<=t)) then return false;end if;
 if exists(select 1 from ks_auto_execution_gateway.dispatch_ledger where claim_id=p_claim_id or attempt_id=p_attempt_id or approval_hash=p_approval_hash) then return false;end if;
 day_start:=date_trunc('day',t at time zone 'UTC') at time zone 'UTC';
 -- Automatic spending cap only; unresolved attempts carry forward. Shared
 -- reseller exclusion still prevents overlapping manual/provider work.
 select coalesce(sum(l.cost_units),0),count(*) into used_units,used_orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts v using(attempt_id)
 where l.reseller_id=a.reseller_id and (l.authorized_at>=day_start or v.state<>'credentials_ready' or v.updated_at>=day_start);
 if used_units+a.credit_cost_units>cfg.max_daily_units or used_orders>=cfg.max_daily_orders then return false;end if;
 -- Existing begin RPC locks profile, receipt, attempt and the seven-way
 -- reseller dispatch guard; failures roll back the entire transaction.
 if public.ks_begin_live_provisioning(p_attempt_id,p_attempt_token,p_owner,p_digest,cfg.sponsor_id,p_approval_hash,p_approval_expires,a.credit_cost_units,p_balance) is distinct from true then return false;end if;
 insert into ks_auto_execution_gateway.dispatch_ledger(claim_id,attempt_id,reseller_id,policy_revision,sponsor_id,approval_hash,cost_units)
 values(p_claim_id,p_attempt_id,a.reseller_id,cfg.revision,cfg.sponsor_id,p_approval_hash,a.credit_cost_units);
 return true;
end $function$
