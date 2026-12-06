-- Locked, administrator-only notification gateway; never calls provider.
create function ks_live_execution_gateway.notify(p_actor uuid,p_auth_session uuid,p_exp bigint,p_operation text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform ks_live_execution_gateway.assert_operator(p_actor,p_auth_session,p_exp);
 if p_args is null or jsonb_typeof(p_args)<>'object' or pg_column_size(p_args)>4096 then raise exception 'invalid_notification_arguments';end if;
 if p_operation='ks_prepare_verified_live_confirmation' then
  return public.ks_prepare_verified_live_confirmation(p_args->>'p_session',(p_args->>'p_owner')::uuid,p_args->>'p_intent',(p_args->>'p_amount')::integer,p_args->>'p_tier',(p_args->>'p_connections')::integer);
 elsif p_operation='ks_finish_live_confirmation' then
  return public.ks_finish_live_confirmation(p_args->>'p_session',p_args->>'p_email_id');
 end if;
 raise exception using errcode='42501',message='unsupported_notification_operation';
end $$;
revoke all on function ks_live_execution_gateway.notify(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator;
