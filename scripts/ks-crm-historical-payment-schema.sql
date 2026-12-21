-- Historical actual receipts only. Never adjusts service or charges a customer.
begin;
create function public.ks_crm_historical_payment(p_customer uuid,p_panel bigint,p_actor uuid,p_operation uuid,p_payment uuid,p_expected jsonb,p_proposed jsonb,p_reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.iptv_customers%rowtype; old public.iptv_payments%rowtype; previous public.iptv_customer_activity%rowtype;
 request jsonb; before_values jsonb; cents integer; paid_date date; method text; payment_id uuid; received timestamptz;
begin
 if p_customer is null or p_panel is null or p_actor is null or p_operation is null or p_reason is null or length(btrim(p_reason)) not between 3 and 400 or p_reason ~ '[[:cntrl:]]'
 or jsonb_typeof(p_proposed) is distinct from 'object'
 or (select array_agg(key order by key) from jsonb_object_keys(p_proposed) key) is distinct from array['amountCents','method','paidDate']::text[]
 or coalesce(p_proposed->>'amountCents','') !~ '^[1-9][0-9]{0,6}$'
 or coalesce(p_proposed->>'paidDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or coalesce(p_proposed->>'method','') not in ('cash','cash_app','zelle','paypal','venmo','bank_transfer','card_external','other')
 or (p_payment is null) is distinct from (p_expected is null)
 then raise exception 'historical_payment_invalid'; end if;
 cents=(p_proposed->>'amountCents')::integer; paid_date=(p_proposed->>'paidDate')::date; method=p_proposed->>'method';
 if cents not between 1 and 1000000 or paid_date<'2000-01-01'::date or paid_date>(now() at time zone 'America/New_York')::date
 then raise exception 'historical_payment_invalid'; end if;
 received=paid_date::timestamp at time zone 'America/New_York';
 payment_id=coalesce(p_payment,p_operation);
 request=jsonb_build_object('actor',p_actor,'customer',p_customer,'panel',p_panel,'payment',payment_id,'expected',p_expected,'proposed',p_proposed,'reason',btrim(p_reason));
 perform pg_advisory_xact_lock(hashtextextended(p_operation::text,0));
 select * into previous from public.iptv_customer_activity where id=p_operation;
 if found then
   if previous.activity_type<>'historical_payment' or previous.customer_id<>p_customer or previous.details::jsonb is distinct from request then raise exception 'historical_payment_conflict'; end if;
   return jsonb_build_object('customerId',p_customer,'paymentId',payment_id,'operationId',p_operation);
 end if;
 select * into c from public.iptv_customers where id=p_customer and external_id=p_panel for update;
 if not found or c.external_id=3363337 or coalesce(c.trial,false) or coalesce(c.payment_status,'') in ('personal','trial','preview_test')
 or coalesce(c.source,'') in ('roomba_preview_paid','roomba_preview_trial') then raise exception 'historical_payment_excluded'; end if;
 if p_payment is not null then
   select * into old from public.iptv_payments where id=p_payment and customer_id=p_customer for update;
   if not found or old.reference is distinct from 'ks-historical-payment-v1' or left(old.payment_method,18) is distinct from 'manual_historical_' or old.payment_status<>'paid'
   then raise exception 'historical_payment_not_editable'; end if;
   before_values=jsonb_build_object('amountCents',(old.amount*100)::integer,'method',substring(old.payment_method from 19),'paidDate',to_char(old.paid_at at time zone 'America/New_York','YYYY-MM-DD'));
   if before_values is distinct from p_expected or before_values=p_proposed then raise exception 'historical_payment_stale'; end if;
 end if;
 if exists(select 1 from public.iptv_payments p where p.customer_id=p_customer and p.id<>payment_id and p.payment_status='paid'
 and p.amount=cents::numeric/100 and (p.paid_at at time zone 'America/New_York')::date=paid_date)
 then raise exception 'historical_payment_duplicate'; end if;
 if p_payment is null then
   insert into public.iptv_payments(id,customer_id,amount,payment_method,payment_status,paid_at,reference,notes)
   values(payment_id,p_customer,cents::numeric/100,'manual_historical_'||method,'paid',received,'ks-historical-payment-v1',btrim(p_reason));
 else
   update public.iptv_payments set amount=cents::numeric/100,payment_method='manual_historical_'||method,paid_at=received,notes=btrim(p_reason) where id=payment_id;
 end if;
 insert into public.iptv_customer_activity(id,customer_id,activity_type,title,details)
 values(p_operation,p_customer,'historical_payment',case when p_payment is null then 'Historical payment recorded' else 'Historical payment corrected' end,request::text);
 return jsonb_build_object('customerId',p_customer,'paymentId',payment_id,'operationId',p_operation);
end;
$$;
revoke all on function public.ks_crm_historical_payment(uuid,bigint,uuid,uuid,uuid,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.ks_crm_historical_payment(uuid,bigint,uuid,uuid,uuid,jsonb,jsonb,text) to service_role;
commit;
