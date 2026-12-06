-- Locked candidate: service-only narrow entry points; no grants at installation.
create table public.ks_live_checkout_control(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
alter table public.ks_live_checkout_control enable row level security;
revoke all on public.ks_live_checkout_control from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator;
insert into public.ks_live_checkout_control(singleton,enabled) values(true,false);

create function public.ks_assert_live_new_checkout_owner(p_owner uuid,p_request uuid,p_email text) returns void
language plpgsql security invoker set search_path='' as $$
declare p public.profiles%rowtype;
begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and enabled) then raise exception 'live_checkout_locked';end if;
 if p_owner is null or p_request is null or p_email is null then raise exception 'checkout_owner_required';end if;
 select * into p from public.profiles where id=p_owner for update;
 if not found or p.subscription_status is distinct from 'inactive' or p.active_connections is distinct from 0
 or p.subscription_expires_at is not null or p.stripe_checkout_session_id is not null or p.stripe_payment_intent_id is not null
 or lower(btrim(p.email)) is distinct from lower(btrim(p_email))
 or not exists(select 1 from auth.users u where u.id=p_owner and u.email_confirmed_at is not null and u.is_anonymous=false and lower(btrim(u.email))=lower(btrim(p_email)) and (u.banned_until is null or u.banned_until<=clock_timestamp()))
 or public.ks_assert_preview_new_customer(p_owner) is distinct from true
 or exists(select 1 from public.ks_crm_portal_links where user_id=p_owner)
 or exists(select 1 from public.ks_payment_receipts where user_id=p_owner and livemode)
 or exists(select 1 from public.ks_live_checkout_requests where user_id=p_owner and request_id<>p_request)
 then raise exception 'new_service_checkout_requires_review';end if;
end $$;

create function public.ks_reserve_verified_new_checkout(p_user_id uuid,p_request_id uuid,p_tier text,p_connections integer,p_kind text,p_origin text,p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if p_kind is distinct from 'new_service' or p_origin is distinct from 'https://kristalstream.com' then raise exception 'new_service_checkout_required';end if;
 perform public.ks_assert_live_new_checkout_owner(p_user_id,p_request_id,p_email);
 return public.ks_reserve_live_checkout_request(p_user_id,p_request_id,p_tier,p_connections,p_kind,p_origin,p_email);
end $$;
create function public.ks_bind_verified_new_checkout(p_user_id uuid,p_request_id uuid,p_session_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.ks_live_checkout_requests%rowtype;
begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and enabled) then raise exception 'live_checkout_locked';end if;
 select * into r from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id;
 if not found or r.kind is distinct from 'new_service' or r.return_origin is distinct from 'https://kristalstream.com' then raise exception 'new_service_checkout_required';end if;
 perform public.ks_assert_live_new_checkout_owner(p_user_id,p_request_id,r.customer_email);
 return public.ks_bind_live_checkout_request(p_user_id,p_request_id,p_session_id);
end $$;
revoke all on function public.ks_assert_live_new_checkout_owner(uuid,uuid,text),public.ks_reserve_verified_new_checkout(uuid,uuid,text,integer,text,text,text),public.ks_bind_verified_new_checkout(uuid,uuid,text) from public,anon,authenticated,service_role,ks_saved_order_worker,ks_live_order_worker,authenticator;
