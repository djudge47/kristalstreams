-- Reuse existing checkout requests and binding functions for the complete catalog.
-- No public access or activation. The receipt-only and single-customer pilot remain intact.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled)
 or not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled)
 then raise exception 'locked_controls_required';end if;
end $$;
alter table public.ks_live_checkout_control add column catalog_checkout_enabled boolean not null default false;
alter table public.ks_live_checkout_control add constraint ks_catalog_checkout_exclusive check(not catalog_checkout_enabled or (pilot_owner is null and pilot_until is null));
create function public.ks_assert_catalog_checkout(p_owner uuid,p_request uuid,p_email text,p_tier text,p_connections integer,p_reseller text,p_package text,p_fingerprint text,p_cost bigint,p_balance bigint,p_checked_at timestamptz) returns void
language plpgsql security invoker set search_path='' as $$
declare p public.profiles%rowtype; cfg ks_auto_execution_gateway.dispatch_policy%rowtype;
 pkg ks_auto_execution_gateway.verified_package_catalog%rowtype; t timestamptz; used numeric; orders bigint;
begin
 -- Serialize admissions on the existing control row, including both reserve and bind.
 perform 1 from public.ks_live_checkout_control where singleton and enabled and catalog_checkout_enabled for update;
 if not found then raise exception 'live_checkout_locked';end if;
 t:=clock_timestamp();
 perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>t+interval '90 minutes' for share;
 if not found then raise exception 'automatic_fulfillment_unavailable';end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_reseller and enabled and valid_until>t+interval '90 minutes' for share;
 if not found or not exists(select 1 from ks_live_execution_gateway.execution_control e join auth.users u on u.id=e.operator_id where e.singleton and not e.enabled and e.operator_id=cfg.sponsor_id and u.email_confirmed_at is not null and u.is_anonymous is false and (u.banned_until is null or u.banned_until<=t))
 or not exists(select 1 from pg_roles where rolname='ks_auto_order_worker' and rolcanlogin and rolvaliduntil>t+interval '90 minutes')
 or not has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','USAGE')
 or not has_function_privilege('ks_auto_order_worker','ks_auto_execution_gateway.claim_next()','EXECUTE')
 or not has_function_privilege('ks_auto_order_worker','ks_auto_execution_gateway.read_package_policy(uuid,text)','EXECUTE')
 or not has_function_privilege('ks_auto_order_worker','ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz)','EXECUTE')
 or not has_function_privilege('ks_auto_order_worker','ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb)','EXECUTE')
 or not has_function_privilege('ks_auto_order_worker','ks_auto_execution_gateway.notify_claim(uuid,text,jsonb)','EXECUTE')
 then raise exception 'automatic_fulfillment_unavailable';end if;
 select k.* into pkg from ks_auto_execution_gateway.verified_package_catalog k join ks_auto_execution_gateway.package_approval a
 on a.package_id=k.package_id and a.fingerprint=k.fingerprint and a.cost_units=k.cost_units
 where k.tier=p_tier and k.connections=p_connections and a.reseller_id=cfg.reseller_id and a.policy_revision=cfg.revision and a.enabled for share of a;
 if not found or pkg.package_id is distinct from p_package or pkg.fingerprint is distinct from p_fingerprint or pkg.cost_units is distinct from p_cost
 or p_checked_at is null or p_checked_at>t or p_checked_at<t-interval '30 seconds'
 or pkg.cost_units>cfg.max_order_units or p_balance is null or p_balance>1000000000000 or p_balance::numeric<pkg.cost_units::numeric+cfg.min_reserve_units
 then raise exception 'package_unavailable';end if;
 select coalesce(sum(l.cost_units),0),count(*) into used,orders
 from ks_auto_execution_gateway.dispatch_ledger l join public.ks_live_provisioning_attempts a using(attempt_id)
 where l.reseller_id=cfg.reseller_id and (l.authorized_at>=date_trunc('day',t at time zone 'UTC') at time zone 'UTC' or a.state<>'credentials_ready' or a.updated_at>=date_trunc('day',t at time zone 'UTC') at time zone 'UTC');
 if used+pkg.cost_units>cfg.max_daily_units or orders>=cfg.max_daily_orders then raise exception 'daily_capacity_unavailable';end if;
 -- One unresolved checkout across all plans until settled or verified expired.
 -- Never treat the local clock alone as proof that a bound Stripe session is unpaid.
 if exists(select 1 from public.ks_live_checkout_requests r where r.livemode is true
 and (r.user_id,r.request_id) is distinct from (p_owner,p_request)
 and not exists(select 1 from public.ks_setup_order_queue q join public.ks_live_provisioning_attempts a on a.checkout_session_id=q.checkout_session_id and a.user_id=q.user_id and a.payment_intent_id=q.payment_intent_id
 where q.checkout_session_id=r.checkout_session_id and q.user_id=r.user_id and q.fulfillment_status='setup_complete' and a.state='credentials_ready'))
 or exists(select 1 from public.ks_setup_order_queue q where q.livemode is true and q.fulfillment_status in ('awaiting_activation','requires_review'))
 then raise exception 'checkout_capacity_reserved';end if;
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
create function public.ks_reserve_catalog_checkout(p_user_id uuid,p_request_id uuid,p_tier text,p_connections integer,p_kind text,p_origin text,p_email text,p_reseller text,p_package text,p_fingerprint text,p_cost bigint,p_balance bigint,p_checked_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb;
begin
 if p_kind is distinct from 'new_service' or p_origin is distinct from 'https://kristalstream.com' then raise exception 'new_service_checkout_required';end if;
 perform public.ks_assert_catalog_checkout(p_user_id,p_request_id,p_email,p_tier,p_connections,p_reseller,p_package,p_fingerprint,p_cost,p_balance,p_checked_at);
 saved:=public.ks_reserve_live_checkout_request(p_user_id,p_request_id,p_tier,p_connections,p_kind,p_origin,p_email);
 if not exists(select 1 from ks_auto_execution_gateway.verified_package_catalog where tier=p_tier and connections=p_connections and price_cents=(saved->>'amount_cents')::integer) then raise exception 'checkout_price_mismatch';end if;
 return saved;
end $$;
create function public.ks_bind_catalog_checkout(p_user_id uuid,p_request_id uuid,p_session_id text,p_reseller text,p_package text,p_fingerprint text,p_cost bigint,p_balance bigint,p_checked_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.ks_live_checkout_requests%rowtype;
begin
 select * into r from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id;
 if not found or r.kind is distinct from 'new_service' or r.return_origin is distinct from 'https://kristalstream.com' then raise exception 'new_service_checkout_required';end if;
 perform public.ks_assert_catalog_checkout(p_user_id,p_request_id,r.customer_email,r.tier,r.connections,p_reseller,p_package,p_fingerprint,p_cost,p_balance,p_checked_at);
 return public.ks_bind_live_checkout_request(p_user_id,p_request_id,p_session_id);
end $$;
revoke all on function public.ks_assert_catalog_checkout(uuid,uuid,text,text,integer,text,text,text,bigint,bigint,timestamptz),public.ks_reserve_catalog_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz),public.ks_bind_catalog_checkout(uuid,uuid,text,text,text,text,bigint,bigint,timestamptz) from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_live_order_worker,ks_saved_order_worker;
commit;
