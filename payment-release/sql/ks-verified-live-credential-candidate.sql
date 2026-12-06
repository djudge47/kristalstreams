-- Locked production credential read wrappers. No write operations or grants.
create function public.ks_find_live_login_reference(p_owner uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('accountId',p_owner,'reference',p.stripe_checkout_session_id)
 from public.profiles p join auth.users u on u.id=p.id
 where p.id=p_owner and u.is_anonymous=false and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=statement_timestamp())
 and p.stripe_checkout_session_id ~ '^cs_live_[A-Za-z0-9]+$'
 and exists(select 1 from public.ks_live_streaming_logins l where l.user_id=p_owner and l.checkout_session_id=p.stripe_checkout_session_id)
$$;
create function public.ks_read_verified_live_login(p_owner uuid,p_session text,p_intent text,p_amount integer,p_tier text,p_connections integer,p_reveal boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s jsonb;
begin
 if p_reveal is null or not exists(select 1 from auth.users where id=p_owner and (banned_until is null or banned_until<=statement_timestamp())) then return null;end if;
 s:=public.ks_read_verified_live_payment_status(p_owner,p_session,p_intent,p_amount,p_tier,p_connections);
 if s->>'state' is distinct from 'setup_complete' then return null;end if;
 return public.ks_read_live_streaming_login(p_owner,p_session,p_reveal);
end $$;
revoke all on function public.ks_find_live_login_reference(uuid),public.ks_read_verified_live_login(uuid,text,text,integer,text,integer,boolean) from public,anon,authenticated,service_role,ks_live_order_worker,ks_saved_order_worker,authenticator;
