CREATE OR REPLACE FUNCTION ks_auto_execution_gateway.notify_claim(p_claim uuid, p_operation text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c ks_auto_execution_gateway.claims%rowtype;
begin
 if session_user<>'ks_auto_order_worker' then raise exception using errcode='42501',message='automatic_worker_identity_required';end if;
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>4096 then raise exception 'automatic_notification_denied';end if;
 select * into c from ks_auto_execution_gateway.claims where claim_id=p_claim;
 if not found or p_args->>'p_session' is distinct from c.checkout_session_id or not exists(select 1 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id) where l.claim_id=c.claim_id and a.checkout_session_id=c.checkout_session_id and a.user_id=c.owner_id and a.payment_intent_id=c.payment_intent_id and a.state='credentials_ready') then raise exception 'automatic_notification_denied';end if;
 if p_operation='prepare' then
  if (p_args->>'p_owner')::uuid is distinct from c.owner_id or p_args->>'p_intent' is distinct from c.payment_intent_id or (p_args->>'p_amount')::int is distinct from 2000 or p_args->>'p_tier' is distinct from 'bronze' or (p_args->>'p_connections')::int is distinct from 1 then raise exception 'automatic_notification_denied';end if;
  if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp()) then return jsonb_build_object('status','not_ready');end if;
  return public.ks_prepare_verified_live_confirmation(c.checkout_session_id,c.owner_id,c.payment_intent_id,2000,'bronze',1);
 elsif p_operation='finish' then
  return public.ks_finish_live_confirmation(c.checkout_session_id,p_args->>'p_email_id');
 end if;
 raise exception 'automatic_notification_denied';
end $function$
