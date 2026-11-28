do $$begin if current_database()<>'ks_disposable_saved_order_test' or current_setting('server_version_num')<>'150014' then raise exception 'disposable_pg15_required';end if;end$$;
alter table public.iptv_customers add column id uuid primary key default gen_random_uuid(),add column external_id bigint unique,add column username text unique,add column customer_name text,add column package_name text,add column trial boolean,add column connections_allowed integer,add column expiration_at timestamptz,add column renewal_at timestamptz,add column monthly_price numeric,add column payment_status text,add column account_status text,add column source text,add column iptv_password text;
create table public.iptv_customer_activity(customer_id uuid,activity_type text,title text,details text);
alter table public.ks_preview_paid_fulfillments add column crm_customer_id uuid unique,add column approver_id uuid,add column approval_hash text,add column credit_cost_units numeric,add column balance_before_units numeric,add column approved_at timestamptz,add primary key(attempt_id);
alter table public.ks_preview_streaming_logins add column user_id uuid,add column checkout_session_id text,add primary key(attempt_id);
alter table public.ks_preview_reseller_dispatches add column claimed_at timestamptz default clock_timestamp();
alter table public.ks_setup_review_completions add column attempt_id uuid unique,add column user_id uuid,add column cost_units bigint,add column completed_at timestamptz,add primary key(claim_id);
CREATE OR REPLACE FUNCTION public.ks_commit_preview_paid_setup(p_attempt_id uuid, p_claim_token uuid, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.ks_preview_provisioning_attempts%rowtype; r public.ks_payment_receipts%rowtype;
 f public.ks_preview_paid_fulfillments%rowtype; c public.iptv_customers%rowtype; approval public.ks_preview_reseller_dispatches%rowtype; customer_id uuid;
begin
 -- Consistent lock order: receipt before attempt (the reservation uses this order too).
 select r0.* into r from public.ks_payment_receipts r0 join public.ks_preview_provisioning_attempts a0
 on a0.checkout_session_id=r0.checkout_session_id where a0.attempt_id=p_attempt_id for update of r0;
 select * into a from public.ks_preview_provisioning_attempts where attempt_id=p_attempt_id for update;
 if not found or a.claim_token is distinct from p_claim_token or r.user_id is distinct from a.user_id
   or r.livemode is distinct from false or r.activated is distinct from false or r.expires_at is not null
   or r.payment_intent_id is distinct from a.payment_intent_id
   or p_username is null or p_username !~ '^[A-Za-z0-9_.-]{8,64}$'
   or encode(extensions.digest(p_username,'sha256'),'hex')<>a.username_hash then raise exception 'verified_paid_setup_required'; end if;
 select * into f from public.ks_preview_paid_fulfillments where attempt_id=a.attempt_id;
 if found then
   select * into c from public.iptv_customers where id=f.crm_customer_id;
   if a.state<>'credentials_ready' or f.user_id<>a.user_id or f.checkout_session_id<>a.checkout_session_id
     or not found or c.source<>'roomba_preview_paid' or c.external_id<>a.provider_line_id::bigint or c.username<>p_username
   then raise exception 'paid_completion_binding_changed'; end if;
   return jsonb_build_object('ok',true,'state','credentials_ready','replayed',true);
 end if;
 if a.state<>'provider_verified' or a.provider_expires_at<=clock_timestamp()
   or not exists(select 1 from public.ks_preview_reseller_dispatches where attempt_id=a.attempt_id and reseller_id=a.reseller_id)
   or not exists(select 1 from public.ks_preview_paid_orders where checkout_session_id=a.checkout_session_id and fulfillment_status='awaiting_activation')
 then raise exception 'verified_paid_setup_required'; end if;
 perform public.ks_assert_preview_new_customer(a.user_id);
 if exists(select 1 from public.iptv_customers where external_id=a.provider_line_id::bigint or username=p_username) then raise exception 'crm_identity_conflict'; end if;
 insert into public.iptv_customers(external_id,username,customer_name,package_name,trial,connections_allowed,expiration_at,
   renewal_at,monthly_price,payment_status,account_status,source)
 values(a.provider_line_id::bigint,p_username,'Private Preview paid setup',initcap(r.tier)||' · '||a.package_months||' months',false,
   a.connections,a.provider_expires_at,null,0,'preview_test','active','roomba_preview_paid') returning id into customer_id;
 select * into strict approval from public.ks_preview_reseller_dispatches where attempt_id=a.attempt_id;
 insert into public.ks_preview_paid_fulfillments(attempt_id,checkout_session_id,user_id,crm_customer_id,approver_id,approval_hash,credit_cost_units,balance_before_units,approved_at)
 values(a.attempt_id,a.checkout_session_id,a.user_id,customer_id,approval.approver_id,approval.approval_hash,approval.credit_cost_units,approval.balance_units,approval.claimed_at);
 insert into public.iptv_customer_activity(customer_id,activity_type,title,details)
 values(customer_id,'roomba_preview_paid_setup','Verified Preview paid setup',
   'Sandbox payment with separately approved real provider setup. No live customer charge or revenue recorded. Login remains encrypted.');
 perform public.ks_complete_preview_login(a.attempt_id,a.claim_token);
 update public.ks_preview_paid_orders set fulfillment_status='setup_complete' where checkout_session_id=a.checkout_session_id;
 delete from public.ks_preview_reseller_dispatches where attempt_id=a.attempt_id;
 return jsonb_build_object('ok',true,'state','credentials_ready','replayed',false);
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_complete_preview_login(p_attempt_id uuid, p_claim_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a public.ks_preview_provisioning_attempts%rowtype;
begin

 select * into a
 from public.ks_preview_provisioning_attempts
 where attempt_id=p_attempt_id
 for update;

 if not found
 or a.claim_token is distinct from p_claim_token
 then
  raise exception 'invalid_attempt_claim';
 end if;

 if a.state='credentials_ready' then
  return false;
 end if;

 if a.state <> 'provider_verified' then
  raise exception 'provider_verification_required';
 end if;

 insert into public.ks_preview_streaming_logins(
 attempt_id,
 checkout_session_id,
 user_id
 )
 values(
 a.attempt_id,
 a.checkout_session_id,
 a.user_id
 );

 update public.ks_preview_provisioning_attempts
 set state='credentials_ready'
 where attempt_id=a.attempt_id;

 return true;

end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_complete_reviewed_preview_setup(p_claim_id uuid, p_attempt_id uuid, p_claim_token uuid, p_user_id uuid, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c public.ks_setup_review_claims%rowtype;
  a public.ks_preview_provisioning_attempts%rowtype;
  s public.ks_setup_review_completions%rowtype;
  b public.ks_setup_review_budgets%rowtype;
  result jsonb;
begin
  select * into c from public.ks_setup_review_claims where claim_id=p_claim_id;
  if not found or c.user_id is distinct from p_user_id or c.environment<>'preview' then raise exception 'preview_review_owner_required'; end if;
  perform 1 from public.profiles where id=c.user_id for update;
  perform 1 from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id for update;
  perform 1 from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id for update;
  perform 1 from public.ks_setup_review_claims where claim_id=c.claim_id for update;
  select * into a from public.ks_preview_provisioning_attempts where attempt_id=p_attempt_id for update;
  if not found or a.claim_token is distinct from p_claim_token
    or (a.user_id,a.checkout_session_id,a.payment_intent_id,a.reseller_id,a.package_id)
      is distinct from (c.user_id,c.checkout_session_id,c.payment_intent_id,c.reseller_id,c.package_id)
    then raise exception 'reviewed_attempt_binding_changed'; end if;
  select * into s from public.ks_setup_review_completions where claim_id=c.claim_id;
  if found then
    if s.attempt_id<>a.attempt_id or a.state<>'credentials_ready'
      or p_username is null or encode(extensions.digest(p_username,'sha256'),'hex')<>a.username_hash
      or not exists(select 1 from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id and fulfillment_status='setup_complete')
      then raise exception 'reviewed_completion_binding_changed'; end if;
    return jsonb_build_object('ok',true,'state','credentials_ready','claim_id',c.claim_id,'attempt_id',a.attempt_id,
      'reference',c.checkout_session_id,'account_id',c.user_id,'expires_at',a.provider_expires_at,'may_dispatch',false,'replayed',true);
  end if;
  if a.state<>'provider_verified' then raise exception 'saved_provider_verification_required'; end if;
  -- Reuses the existing guarded CRM/completion/encrypted-login transaction.
  -- This function neither reserves an attempt nor sends a provider request.
  result:=public.ks_commit_preview_paid_setup(a.attempt_id,p_claim_token,p_username);
  if result->>'ok' is distinct from 'true' or result->>'state' is distinct from 'credentials_ready' then raise exception 'preview_completion_not_saved'; end if;
  select * into b from public.ks_setup_review_budgets where reseller_id=c.reseller_id and utc_day=c.utc_day for update;
  if not found then raise exception 'review_budget_required'; end if;
  insert into public.ks_setup_review_completions(claim_id,attempt_id,user_id,checkout_session_id,reseller_id,utc_day,cost_units,before_spent,before_reserved,after_spent,after_reserved)
    values(c.claim_id,a.attempt_id,c.user_id,c.checkout_session_id,c.reseller_id,c.utc_day,c.cost_units,b.spent_units,b.reserved_units,b.spent_units+c.cost_units,b.reserved_units-c.cost_units);
  update public.ks_setup_order_queue set fulfillment_status='setup_complete' where checkout_session_id=c.checkout_session_id;
  update public.ks_setup_review_budgets set reserved_units=reserved_units-c.cost_units,spent_units=spent_units+c.cost_units
    where reseller_id=c.reseller_id and utc_day=c.utc_day;
  delete from public.ks_setup_review_reseller_slots where claim_id=c.claim_id;
  return jsonb_build_object('ok',true,'state','credentials_ready','claim_id',c.claim_id,'attempt_id',a.attempt_id,
    'reference',c.checkout_session_id,'account_id',c.user_id,'expires_at',a.provider_expires_at,'may_dispatch',false,'replayed',false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_guard_preview_login_binding()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a public.ks_preview_provisioning_attempts%rowtype;
begin

 select * into a
 from public.ks_preview_provisioning_attempts
 where attempt_id=new.attempt_id;

 if not found
 or a.state <> 'provider_verified'
 or a.user_id is distinct from new.user_id
 or a.checkout_session_id is distinct from new.checkout_session_id
 or a.provider_expires_at <= now()
 or not exists(
  select 1
  from public.ks_payment_receipts r
  where r.checkout_session_id=a.checkout_session_id
  and r.user_id=a.user_id
  and r.livemode=false
 ) then

  raise exception 'verified_owner_login_binding_required';

 end if;

 return new;

end;
$function$;

CREATE OR REPLACE FUNCTION public.ks_guard_reviewed_preview_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c public.ks_setup_review_claims%rowtype;
  a public.ks_preview_provisioning_attempts%rowtype;
  r public.ks_payment_receipts%rowtype;
  q public.ks_setup_order_queue%rowtype;
  f public.ks_preview_paid_fulfillments%rowtype;
  b public.ks_setup_review_budgets%rowtype;
  expected_binding text;
begin
  if tg_op<>'INSERT' then raise exception 'review_completion_is_immutable'; end if;
  select * into c from public.ks_setup_review_claims where claim_id=new.claim_id;
  if not found then raise exception 'review_claim_required'; end if;
  -- Same profile -> receipt -> queue -> claim -> budget order as the wrapper.
  perform 1 from public.profiles where id=c.user_id for update;
  select * into r from public.ks_payment_receipts where checkout_session_id=c.checkout_session_id for update;
  select * into q from public.ks_setup_order_queue where checkout_session_id=c.checkout_session_id for update;
  perform 1 from public.ks_setup_review_claims where claim_id=c.claim_id for update;
  select * into a from public.ks_preview_provisioning_attempts where attempt_id=new.attempt_id;
  select * into f from public.ks_preview_paid_fulfillments where attempt_id=new.attempt_id;
  -- Match the established server JSON binding byte-for-byte. jsonb::text would
  -- reorder keys/add spaces and must not replace this canonical encoding.
  expected_binding:=encode(extensions.digest(
    '{"sessionId":'||to_json(r.checkout_session_id)::text||',"ownerId":'||to_json(c.user_id::text)::text
    ||',"intentId":'||to_json(c.payment_intent_id)::text||',"tier":'||to_json(r.tier)::text
    ||',"connections":'||r.connections::text||',"amountCents":'||r.amount_cents::text
    ||',"resellerId":'||to_json(c.reseller_id)::text||',"packageFingerprint":'||to_json(c.package_fingerprint)::text||'}','sha256'),'hex');
  if c.environment is distinct from 'preview' or c.state is distinct from 'reserved_for_review'
    or r.livemode is distinct from false or r.activated is distinct from false or r.expires_at is not null
    or q.fulfillment_status is distinct from 'awaiting_activation'
    or (r.user_id,r.payment_intent_id,r.checkout_session_id) is distinct from (c.user_id,c.payment_intent_id,c.checkout_session_id)
    or (new.user_id,new.checkout_session_id,new.reseller_id,new.utc_day,new.cost_units)
       is distinct from (c.user_id,c.checkout_session_id,c.reseller_id,c.utc_day,c.cost_units)
    or a.attempt_id is null or a.state is distinct from 'credentials_ready'
    or a.binding_hash is distinct from expected_binding
    or a.package_months is distinct from (case r.tier when 'bronze' then 1 when 'silver' then 3 when 'gold' then 6 when 'platinum' then 12 end)
    or (a.user_id,a.checkout_session_id,a.payment_intent_id,a.reseller_id,a.package_id,a.connections)
       is distinct from (c.user_id,c.checkout_session_id,c.payment_intent_id,c.reseller_id,c.package_id,r.connections)
    or a.expected_credits*1000000 is distinct from c.cost_units::numeric
    or a.created_at<c.reserved_at or a.provider_line_id is null or a.provider_expires_at<=clock_timestamp()
    or f.attempt_id is null or (f.user_id,f.checkout_session_id) is distinct from (c.user_id,c.checkout_session_id)
    or f.credit_cost_units is distinct from c.cost_units::numeric
    or f.balance_before_units is distinct from c.balance_units::numeric
    or f.approved_at<c.reserved_at
    or not exists(select 1 from public.ks_preview_streaming_logins l
      where l.attempt_id=a.attempt_id and l.user_id=c.user_id and l.checkout_session_id=c.checkout_session_id)
    or not exists(select 1 from public.ks_preview_paid_orders p
      where p.checkout_session_id=c.checkout_session_id and p.fulfillment_status='setup_complete')
    or not exists(select 1 from public.iptv_customers customer
      where customer.id=f.crm_customer_id and customer.source='roomba_preview_paid'
      and customer.external_id=a.provider_line_id::bigint and customer.connections_allowed=a.connections
      and customer.expiration_at=a.provider_expires_at and customer.trial=false)
    or not exists(select 1 from public.ks_setup_review_reseller_slots s where s.claim_id=c.claim_id and s.reseller_id=c.reseller_id)
    then raise exception 'separately_verified_preview_completion_required'; end if;
  select * into b from public.ks_setup_review_budgets where reseller_id=c.reseller_id and utc_day=c.utc_day for update;
  if not found or b.reserved_units<c.cost_units
    or (new.before_spent,new.before_reserved,new.after_spent,new.after_reserved)
       is distinct from (b.spent_units,b.reserved_units,b.spent_units+c.cost_units,b.reserved_units-c.cost_units)
    then raise exception 'review_completion_budget_mismatch'; end if;
  new.completed_at:=clock_timestamp();
  return new;
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.ks_record_preview_provider_result(p_attempt_id uuid, p_claim_token uuid, p_line_id text, p_reseller_id text, p_package_id text, p_username_hash text, p_connections integer, p_bouquets integer[], p_expires_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a public.ks_preview_provisioning_attempts%rowtype;
begin

 select * into a
 from public.ks_preview_provisioning_attempts
 where attempt_id=p_attempt_id
 for update;

 if not found
 or a.claim_token is distinct from p_claim_token
 then
  raise exception 'invalid_attempt_claim';
 end if;

 if a.state <> 'dispatching'
 or p_line_id is null
 or p_line_id !~ '^[1-9][0-9]{0,14}$'
 or p_reseller_id is distinct from a.reseller_id
 or p_package_id is distinct from a.package_id
 or p_username_hash is distinct from a.username_hash
 or p_connections is distinct from a.connections
 or p_bouquets is distinct from a.bouquet_ids
 or p_expires_at is null
 or p_expires_at <
 now()+make_interval(days=>27*a.package_months)
 or p_expires_at >
 now()+make_interval(days=>32*a.package_months)
 then
  raise exception 'provider_result_requires_review';
 end if;

 update public.ks_preview_provisioning_attempts
 set state='provider_verified',
 provider_line_id=p_line_id,
 provider_expires_at=p_expires_at
 where attempt_id=a.attempt_id;

 return true;

end;
$function$;

create trigger ks_guard_preview_login_binding before insert on public.ks_preview_streaming_logins for each row execute function public.ks_guard_preview_login_binding();
create trigger ks_guard_reviewed_preview_completion before insert or update or delete on public.ks_setup_review_completions for each row execute function public.ks_guard_reviewed_preview_completion();
create trigger ks_guard_setup_order_queue before insert or update or delete on public.ks_setup_order_queue for each row execute function public.ks_guard_setup_order_queue();
create trigger ks_guard_setup_review_budget before update or delete on public.ks_setup_review_budgets for each row execute function public.ks_guard_setup_review_history();
revoke all on function public.ks_complete_reviewed_preview_setup(uuid,uuid,uuid,uuid,text),public.ks_record_preview_provider_result(uuid,uuid,text,text,text,text,integer,integer[],timestamptz),public.ks_complete_preview_login(uuid,uuid),public.ks_commit_preview_paid_setup(uuid,uuid,text) from public,anon,authenticated,service_role;
