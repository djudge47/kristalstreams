-- Read-only definition snapshot from restored PostgreSQL 15.14; no rows or keys.
CREATE OR REPLACE FUNCTION public.ks_assert_preview_new_customer(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 p public.profiles%rowtype;
begin

 select * into p
 from public.profiles
 where id=p_user_id;

 if not found
 or p.subscription_status='active'
 or p.active_connections<>0
 or p.subscription_expires_at>now()
 then
  raise exception
  'existing_website_access_requires_review';
 end if;

 if exists(
  select 1
  from public.ks_roomba_trial_attempts
  where admin_id=p_user_id
 )
 or exists(
  select 1
  from public.ks_preview_paid_fulfillments
  where user_id=p_user_id
 )
 or exists(
  select 1
  from public.iptv_customers
  where lower(email)=lower(p.email)
 )
 then
  raise exception
  'existing_streaming_access_requires_review';
 end if;

 return true;

end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_guard_preview_paid_customer()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin

 if tg_op='UPDATE'
 and old.source='roomba_preview_paid'
 and (
  to_jsonb(new)-array[
   'notes','device_notes','device_name',
   'device_type','updated_at'
  ]
 ) is distinct from (
  to_jsonb(old)-array[
   'notes','device_notes','device_name',
   'device_type','updated_at'
  ]
 )
 then
  raise exception 'verified_preview_customer_immutable';
 end if;

 if new.source='roomba_preview_paid'
 and (
  new.iptv_password is not null
  or new.trial<>false
  or new.payment_status<>'preview_test'
  or new.monthly_price is distinct from 0::numeric
  or new.renewal_at is not null
  or new.last_payment_at is not null
  or new.email is not null
  or new.phone is not null
 )
 then
  raise exception 'preview_customer_has_no_live_billing';
 end if;

 return new;

end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_guard_receipt_only_activation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.livemode and
    (new.activated,new.expires_at) is distinct from (old.activated,old.expires_at)
    and exists(select 1 from public.ks_setup_order_queue q
      where q.checkout_session_id=old.checkout_session_id and q.livemode) then
    -- The old recorder updates profiles before receipts in one transaction.
    -- Rejecting its receipt update also rolls back its profile mutation.
    raise exception 'receipt_only_order_cannot_use_legacy_activation';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_guard_reseller_reservation_exclusion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_table_schema<>'public' or tg_table_name not in
    ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots',
     'ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots')
    then raise exception 'unsupported_reseller_reservation_table'; end if;
  if tg_op<>'INSERT' then raise exception 'reseller_reservation_is_immutable'; end if;
  if new.reseller_id is null or new.reseller_id !~ '^[1-9][0-9]{0,14}$' then raise exception 'canonical_reseller_reservation_required'; end if;
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'reseller_reservation_requires_read_committed'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0)) then raise exception 'reseller_reservation_busy'; end if;
  if (tg_table_name<>'ks_preview_reseller_dispatches' and exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_setup_review_reseller_slots' and exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_renewal_reseller_slots' and exists(select 1 from public.ks_crm_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_live_renewal_reseller_slots' and exists(select 1 from public.ks_crm_live_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_order_renewal_reseller_slots' and exists(select 1 from public.ks_crm_order_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_paid_renewal_send_reseller_slots' and exists(select 1 from public.ks_paid_renewal_send_reseller_slots where reseller_id=new.reseller_id))
    then raise exception 'reseller_reserved_for_other_work';end if;return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_guard_setup_order_queue()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.ks_payment_receipts%rowtype;
begin
  if tg_op='DELETE' then raise exception 'setup_order_cannot_be_deleted';end if;
  if tg_op='UPDATE' then
    if (to_jsonb(new)-'fulfillment_status') is distinct from (to_jsonb(old)-'fulfillment_status') then raise exception 'setup_order_binding_is_immutable';end if;
    if old.fulfillment_status in ('requires_review','setup_complete') and new.fulfillment_status<>old.fulfillment_status then raise exception 'setup_order_review_cannot_be_reset';end if;
  end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=new.checkout_session_id;
  if not found or (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
    is distinct from (new.payment_intent_id,new.user_id,new.livemode,new.tier,new.connections,new.duration_days,new.amount_cents,new.currency)
    then raise exception 'verified_setup_receipt_required';end if;
  if (r.activated or r.expires_at is not null) and new.fulfillment_status<>'requires_review' then raise exception 'legacy_setup_requires_review';end if;
  if new.fulfillment_status='setup_complete' then
    if r.livemode then
      if not exists(select 1 from public.ks_paid_renewal_completions c join public.ks_paid_renewal_send_operations o using(operation_id)
        join public.ks_paid_renewal_provider_proofs p using(operation_id) join public.iptv_customers v on v.id=c.customer_id
        where c.checkout_session_id=r.checkout_session_id and c.user_id=r.user_id and o.state in ('provider_verified','complete')
          and p.result_expiry=c.new_expiry and o.result_expiry=c.new_expiry and c.connections=r.connections
          and v.expiration_at=c.new_expiry and v.connections_allowed=c.connections and v.package_name=c.package_name)
        then raise exception 'paid_renewal_completion_binding_required';end if;
    elsif not exists(select 1 from public.ks_setup_review_completions s join public.ks_preview_provisioning_attempts a on a.attempt_id=s.attempt_id
      join public.ks_preview_streaming_logins l on l.attempt_id=a.attempt_id
      where s.checkout_session_id=r.checkout_session_id and s.user_id=r.user_id and a.state='credentials_ready'
        and l.user_id=r.user_id and l.checkout_session_id=r.checkout_session_id) then raise exception 'review_completion_binding_required';end if;
  end if;return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_paid_order_route_candidate(p_session text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.ks_payment_receipts%rowtype; q public.ks_setup_order_queue%rowtype;
  i public.ks_setup_purchase_intents%rowtype; u record; c record; b public.ks_live_checkout_requests%rowtype; link_count integer;
  kind text; dest text := 'manual_review'; why text; customer uuid; panel bigint;
begin
  if p_session is null or length(p_session)>200 or p_session !~ '^cs_(test_|live_)?[A-Za-z0-9]+$' then
    raise exception 'invalid_paid_order_reference'; end if;
  select * into r from public.ks_payment_receipts where checkout_session_id=p_session;
  if not found then raise exception 'paid_order_receipt_required'; end if;
  select * into q from public.ks_setup_order_queue where checkout_session_id=p_session;
  if not found or (q.payment_intent_id,q.user_id,q.livemode,q.tier,q.connections,q.duration_days,q.amount_cents,q.currency)
    is distinct from (r.payment_intent_id,r.user_id,r.livemode,r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
    then raise exception 'paid_order_queue_mismatch'; end if;
  select * into i from public.ks_setup_purchase_intents where checkout_session_id=p_session;
  if i.checkout_session_id is null then why:='missing_intent';
  elsif i.user_id is distinct from r.user_id or i.source is distinct from 'authenticated_checkout'
    or i.captured_at>r.recorded_at or i.new_service_attested is distinct from (i.kind='new_service')
    then why:='unverified_intent';
  else kind:=i.kind; end if;

  select id,email,email_confirmed_at,is_anonymous into u from auth.users where id=r.user_id;
  if q.fulfillment_status is distinct from 'awaiting_activation' or r.activated or r.expires_at is not null then
    why:='receipt_requires_review';
  elsif u.id is null or u.email_confirmed_at is null or u.is_anonymous is true
    or nullif(btrim(u.email),'') is null then why:='owner_unconfirmed';
  elsif why is null then
    select count(*) into link_count from public.ks_crm_portal_links where user_id=r.user_id;
    if kind='requires_review' then why:='review_requested';
    elsif kind='new_service' then
      if link_count>0 then why:='existing_service';
      else dest:='new_service_review'; why:='new_service_requested'; end if;
    elsif r.livemode and exists(select 1 from public.ks_live_checkout_requests
      where checkout_session_id=p_session and user_id=r.user_id and binding_version=2) then
      select * into b from public.ks_live_checkout_requests where checkout_session_id=p_session and user_id=r.user_id and binding_version=2;
      select v.id,v.external_id into c from public.ks_crm_portal_links l
        join public.iptv_customers v on v.id=l.customer_id and v.external_id=l.external_id
        where l.user_id=r.user_id and l.customer_id=b.renewal_customer_id and v.external_id=b.renewal_external_id
          and (b.tier,b.connections,b.duration_days,b.amount_cents,b.currency) is not distinct from
            (r.tier,r.connections,r.duration_days,r.amount_cents,r.currency)
          and l.email_at_link=lower(btrim(u.email)) and l.confirmed_at_link=u.email_confirmed_at
          and coalesce(v.source,'') not like 'roomba_preview%' and v.payment_status is distinct from 'preview_test' and v.trial is not true;
      if not found then why:='service_link_stale';
      else dest:='renewal_review'; why:='approved_service_link'; customer:=c.id; panel:=c.external_id; end if;
    elsif link_count=0 then why:='service_link_missing';
    elsif link_count<>1 then why:='service_links_ambiguous';
    else
      select v.id,v.external_id into c from public.ks_crm_portal_links l
        join public.iptv_customers v on v.id=l.customer_id and v.external_id=l.external_id
        where l.user_id=r.user_id and l.email_at_link=lower(btrim(u.email))
          and l.confirmed_at_link=u.email_confirmed_at
          and coalesce(v.source,'') not like 'roomba_preview%'
          and v.payment_status is distinct from 'preview_test' and v.trial is not true;
      if not found then why:='service_link_stale';
      else dest:='renewal_review'; why:='approved_service_link'; customer:=c.id; panel:=c.external_id; end if;
    end if;
  end if;
  return jsonb_build_object('checkout_session_id',r.checkout_session_id,'payment_intent_id',r.payment_intent_id,
    'user_id',r.user_id,'livemode',r.livemode,'request_kind',kind,'destination',dest,'reason',why,
    'customer_id',customer,'external_id',panel);
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_record_paid_checkout(p_session_id text, p_payment_intent_id text, p_user_id uuid, p_livemode boolean, p_tier text, p_connections integer, p_duration_days integer, p_amount_cents integer, p_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  receipt public.ks_payment_receipts%rowtype;
  queued public.ks_setup_order_queue%rowtype;
  prices integer[];
  days integer;
  inserted_count integer;
  queue_inserted_count integer;
begin
  if p_session_id is null or length(p_session_id) > 200
     or p_session_id !~ '^cs_(test_|live_)?[A-Za-z0-9]+$'
     or p_payment_intent_id is null or length(p_payment_intent_id) > 200
     or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$'
     or p_user_id is null or p_livemode is null
     or (not p_livemode and p_session_id !~ '^cs_test_[A-Za-z0-9]+$')
     or (p_livemode and p_session_id ~ '^cs_test_')
     or p_connections is null or p_connections not between 1 and 5
     or p_currency is distinct from 'usd' then
    raise exception 'invalid_payment_details';
  end if;
  case p_tier
    when 'bronze' then prices := array[2000,3500,5000,6500,8000]; days := 30;
    when 'silver' then prices := array[4500,7500,11000,14000,17500]; days := 90;
    when 'gold' then prices := array[6000,10500,15000,19500,24000]; days := 180;
    when 'platinum' then prices := array[9500,16500,23500,30500,37500]; days := 365;
    else raise exception 'invalid_payment_plan';
  end case;
  if p_amount_cents is distinct from prices[p_connections]
     or p_duration_days is distinct from days then
    raise exception 'payment_catalog_mismatch';
  end if;

  -- Match the legacy recorder's profile-before-receipt lock order. Never update
  -- the profile, its timestamp, connection allowance or service end date here.
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'customer_profile_required'; end if;

  insert into public.ks_payment_receipts (
    checkout_session_id, payment_intent_id, user_id, livemode, tier,
    connections, duration_days, amount_cents, currency
  ) values (
    p_session_id, p_payment_intent_id, p_user_id, p_livemode, p_tier,
    p_connections, p_duration_days, p_amount_cents, p_currency
  ) on conflict do nothing;
  get diagnostics inserted_count = row_count;

  select * into receipt from public.ks_payment_receipts
    where checkout_session_id = p_session_id for update;
  if not found then raise exception 'payment_intent_already_recorded'; end if;
  if receipt.payment_intent_id is distinct from p_payment_intent_id
     or receipt.user_id is distinct from p_user_id
     or receipt.livemode is distinct from p_livemode
     or receipt.tier is distinct from p_tier
     or receipt.connections is distinct from p_connections
     or receipt.duration_days is distinct from p_duration_days
     or receipt.amount_cents is distinct from p_amount_cents
     or receipt.currency is distinct from p_currency then
    raise exception 'recorded_payment_mismatch';
  end if;

  -- The same transaction must save both the receipt and its immutable queue
  -- binding. A failure here rolls back a new receipt; an existing receipt is
  -- preserved and can be requeued by an exact later replay.
  insert into public.ks_setup_order_queue (
    checkout_session_id,payment_intent_id,user_id,livemode,tier,connections,
    duration_days,amount_cents,currency,fulfillment_status
  ) values (
    receipt.checkout_session_id,receipt.payment_intent_id,receipt.user_id,receipt.livemode,
    receipt.tier,receipt.connections,receipt.duration_days,receipt.amount_cents,receipt.currency,
    case when receipt.activated or receipt.expires_at is not null then 'requires_review' else 'awaiting_activation' end
  ) on conflict do nothing;
  get diagnostics queue_inserted_count = row_count;
  select * into queued from public.ks_setup_order_queue
    where checkout_session_id = p_session_id for update;
  if not found or
    (queued.payment_intent_id,queued.user_id,queued.livemode,queued.tier,queued.connections,
      queued.duration_days,queued.amount_cents,queued.currency)
    is distinct from
    (receipt.payment_intent_id,receipt.user_id,receipt.livemode,receipt.tier,receipt.connections,
      receipt.duration_days,receipt.amount_cents,receipt.currency) then
    raise exception 'setup_order_binding_mismatch';
  end if;
  if (receipt.activated or receipt.expires_at is not null) and queued.fulfillment_status = 'awaiting_activation' then
    update public.ks_setup_order_queue set fulfillment_status = 'requires_review'
      where checkout_session_id = p_session_id returning * into queued;
  end if;

  -- Old activated receipts are preserved and require a separate reconciliation.
  -- A recorded website activation is never proof that an XUI line is ready.
  return jsonb_build_object(
    'ok', true, 'payment_recorded', true, 'test_mode', not receipt.livemode,
    'receipt_reference', receipt.checkout_session_id, 'account_id', receipt.user_id,
    'tier', receipt.tier, 'connections_allowed', receipt.connections,
    'activated', false, 'provider_activated', false,
    'legacy_website_activated', receipt.activated,
    'order_status', queued.fulfillment_status, 'order_queued', true,
    'queued_at', queued.queued_at, 'queue_replayed', queue_inserted_count = 0,
    'recorded_at', receipt.recorded_at, 'replayed', inserted_count = 0
  );
end;
$function$;
