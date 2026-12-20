-- Candidate only. Apply after review of preview and separate production approval.
-- No direct authenticated column grants and no XUI/provider operations.
begin;
create function public.ks_crm_manual_adjustment(p_customer uuid,p_panel bigint,p_actor uuid,p_expected jsonb,p_proposed jsonb,p_reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.iptv_customers%rowtype;
 before_values jsonb; after_values jsonb; expected_values jsonb;
 exp timestamptz; renewal timestamptz; price numeric; conn integer; pkg text; state text;
begin
 if p_customer is null or p_panel is null or p_actor is null or p_reason is null or length(btrim(p_reason)) not between 10 and 400 or p_reason ~ '[[:cntrl:]]'
   or jsonb_typeof(p_expected) is distinct from 'object' or jsonb_typeof(p_proposed) is distinct from 'object'
   or not (p_expected ?& array['package_name','connections_allowed','expiration_at','account_status','monthly_price','renewal_at'])
   or not (p_proposed ?& array['package_name','connections_allowed','expiration_at','account_status','monthly_price','renewal_at'])
   or (select count(*) from jsonb_object_keys(p_expected))<>6 or (select count(*) from jsonb_object_keys(p_proposed))<>6
 then raise exception 'invalid_adjustment'; end if;
 select * into c from public.iptv_customers where id=p_customer and external_id=p_panel for update;
 if not found or c.external_id=3363337 or c.source='roomba_preview_paid' or c.payment_status='preview_test'
    or (select count(*) from public.iptv_customers where external_id=p_panel)<>1
 then raise exception 'protected_or_missing_customer'; end if;
 before_values:=jsonb_build_object('package_name',c.package_name,'connections_allowed',c.connections_allowed,'expiration_at',c.expiration_at,
    'account_status',c.account_status,'monthly_price',c.monthly_price,'renewal_at',c.renewal_at);
 expected_values:=jsonb_build_object('package_name',p_expected->>'package_name','connections_allowed',(p_expected->>'connections_allowed')::integer,
    'expiration_at',(p_expected->>'expiration_at')::timestamptz,'account_status',p_expected->>'account_status',
    'monthly_price',(p_expected->>'monthly_price')::numeric,'renewal_at',(p_expected->>'renewal_at')::timestamptz);
 if before_values is distinct from expected_values then raise exception 'stale_adjustment'; end if;
 pkg:=p_proposed->>'package_name'; conn:=(p_proposed->>'connections_allowed')::integer;
 exp:=(p_proposed->>'expiration_at')::timestamptz; state:=p_proposed->>'account_status';
 price:=(p_proposed->>'monthly_price')::numeric; renewal:=(p_proposed->>'renewal_at')::timestamptz;
 if pkg is null or length(btrim(pkg)) not between 1 and 160 or pkg ~ '[[:cntrl:]]' or conn is null or conn not between 1 and 32
    or state is null or state not in ('active','expired','suspended') or (exp is not null and not isfinite(exp))
    or (renewal is not null and not isfinite(renewal)) or (price is not null and (price not between 0 and 10000 or price<>round(price,2)))
 then raise exception 'invalid_adjustment'; end if;
 if (state is distinct from c.account_status or exp is distinct from c.expiration_at)
    and ((state='active' and (exp is null or exp<=now())) or (state='expired' and (exp is null or exp>now())))
 then raise exception 'inconsistent_service_status'; end if;
 if (c.trial or c.payment_status in ('trial','personal') or c.source='roomba_preview_trial')
    and (pkg is distinct from c.package_name or conn is distinct from c.connections_allowed
      or price is distinct from c.monthly_price or renewal is distinct from c.renewal_at)
 then raise exception 'protected_trial_or_personal_billing'; end if;
 after_values:=jsonb_build_object('package_name',pkg,'connections_allowed',conn,'expiration_at',exp,'account_status',state,'monthly_price',price,'renewal_at',renewal);
 if after_values=before_values then raise exception 'no_adjustment'; end if;
 update public.iptv_customers set package_name=pkg,connections_allowed=conn,expiration_at=exp,account_status=state,
    monthly_price=price,renewal_at=renewal where id=p_customer;
 insert into public.iptv_customer_activity(customer_id,activity_type,title,details)
 values(p_customer,'manual_adjustment','Manual CRM adjustment',
    jsonb_build_object('actor',p_actor,'reason',btrim(p_reason),'before',before_values,'after',after_values)::text);
 return jsonb_build_object('customerId',p_customer,'providerWrites',false,'paymentsCreated',false);
end;
$$;
revoke all on function public.ks_crm_manual_adjustment(uuid,bigint,uuid,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.ks_crm_manual_adjustment(uuid,bigint,uuid,jsonb,jsonb,text) to service_role;
commit;
