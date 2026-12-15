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
$function$
;
CREATE OR REPLACE FUNCTION public.ks_bind_live_checkout_request(p_user_id uuid, p_request_id uuid, p_session_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare saved public.ks_live_checkout_requests%rowtype; intent public.ks_setup_purchase_intents%rowtype; stamp timestamptz;
begin
  if p_session_id is null or p_session_id !~ '^cs_live_[A-Za-z0-9]+$' then raise exception 'invalid_checkout_session'; end if;
  select * into saved from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id for update;
  if not found then raise exception 'checkout_request_missing'; end if;
  if saved.checkout_session_id is not null and saved.checkout_session_id is distinct from p_session_id then
    raise exception 'checkout_session_binding_changed'; end if;
  if saved.checkout_session_id is null then
    stamp:=clock_timestamp();
    if extract(epoch from stamp)<saved.created_epoch or extract(epoch from stamp)>=saved.expires_epoch then
      raise exception 'checkout_binding_window_closed'; end if;
    -- A pre-existing intent is ambiguous: never adopt or overwrite it.
    insert into public.ks_setup_purchase_intents(checkout_session_id,user_id,kind,new_service_attested,source,captured_at)
      values(p_session_id,p_user_id,saved.kind,saved.kind='new_service','authenticated_checkout',stamp);
    update public.ks_live_checkout_requests set checkout_session_id=p_session_id,bound_at=stamp
      where user_id=p_user_id and request_id=p_request_id returning * into saved;
  end if;
  select * into intent from public.ks_setup_purchase_intents where checkout_session_id=p_session_id;
  if not found or intent.user_id is distinct from saved.user_id or intent.kind is distinct from saved.kind
    or intent.source is distinct from 'authenticated_checkout'
    or intent.new_service_attested is distinct from (saved.kind='new_service')
    or intent.captured_at is distinct from saved.bound_at then raise exception 'checkout_intent_binding_mismatch'; end if;
  return jsonb_build_object('request',to_jsonb(saved),'intent',to_jsonb(intent));
end;
$function$
;
CREATE OR REPLACE FUNCTION public.ks_guard_live_checkout_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare intent public.ks_setup_purchase_intents%rowtype;
begin
  if tg_op='DELETE' then raise exception 'checkout_request_is_immutable'; end if;
  if tg_op='INSERT' then
    if new.checkout_session_id is not null then raise exception 'checkout_request_must_start_unbound'; end if;
    return new;
  end if;
  if (to_jsonb(new)-array['checkout_session_id','bound_at']) is distinct from
     (to_jsonb(old)-array['checkout_session_id','bound_at'])
    or old.checkout_session_id is not null or new.checkout_session_id is null or new.bound_at is null then
    raise exception 'checkout_request_is_immutable';
  end if;
  select * into intent from public.ks_setup_purchase_intents where checkout_session_id=new.checkout_session_id;
  if not found or intent.user_id is distinct from new.user_id or intent.kind is distinct from new.kind
    or intent.source is distinct from 'authenticated_checkout'
    or intent.new_service_attested is distinct from (new.kind='new_service')
    or intent.captured_at is distinct from new.bound_at then raise exception 'checkout_intent_binding_mismatch'; end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.ks_reserve_live_checkout_request(p_user_id uuid, p_request_id uuid, p_tier text, p_connections integer, p_kind text, p_origin text, p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare saved public.ks_live_checkout_requests%rowtype; days integer; cents integer; stamp bigint;
begin
  if p_user_id is null or p_request_id is null or p_kind is null or p_tier is null or p_connections is null
    or p_email is null or p_origin is null or p_connections not between 1 and 5
    or p_kind not in ('new_service','renewal','requires_review') then raise exception 'invalid_checkout_request'; end if;
  -- Revalidate the confirmed Auth owner with existing minimal column grants.
  -- This function never reads user metadata, sessions or credentials.
  if not exists(select 1 from auth.users u where u.id=p_user_id
    and lower(btrim(u.email))=lower(btrim(p_email)) and u.email_confirmed_at is not null
    and u.is_anonymous is not true) then raise exception 'confirmed_checkout_owner_required'; end if;
  if not exists(select 1 from public.profiles p where p.id=p_user_id
    and lower(btrim(p.email))=lower(btrim(p_email))) then raise exception 'checkout_owner_profile_required'; end if;
  case p_tier
    when 'bronze' then days:=30; cents:=(array[2000,3500,5000,6500,8000])[p_connections];
    when 'silver' then days:=90; cents:=(array[4500,7500,11000,14000,17500])[p_connections];
    when 'gold' then days:=180; cents:=(array[6000,10500,15000,19500,24000])[p_connections];
    when 'platinum' then days:=365; cents:=(array[9500,16500,23500,30500,37500])[p_connections];
    else raise exception 'invalid_checkout_plan';
  end case;
  stamp:=floor(extract(epoch from clock_timestamp()));
  insert into public.ks_live_checkout_requests(user_id,request_id,tier,connections,duration_days,amount_cents,kind,
    customer_email,return_origin,created_epoch,expires_epoch)
    values(p_user_id,p_request_id,p_tier,p_connections,days,cents,p_kind,p_email,p_origin,stamp,stamp+3600)
    on conflict(user_id,request_id) do nothing;
  select * into saved from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id for update;
  if (saved.tier,saved.connections,saved.duration_days,saved.amount_cents,saved.kind,saved.customer_email,saved.return_origin)
    is distinct from (p_tier,p_connections,days,cents,p_kind,p_email,p_origin) then raise exception 'checkout_request_binding_changed'; end if;
  return to_jsonb(saved);
end;
$function$
;
