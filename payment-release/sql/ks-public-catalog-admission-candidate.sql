-- Public new-service checkout admission candidate. NOT an installation or activation script.
-- Source baseline a4fb85c01d4aa931888ca1b9c28b837f7fd2a3f1 / installed gateway inspected Dec 15.
-- No live policy enabled, no grants to public checkout caller, no orders/credits consumed.
begin;
-- This candidate is installation-safe only when both admissions and the
-- automatic worker are locked, and there is no unresolved live work.
do $$begin
 if exists(select 1 from ks_auto_execution_gateway.control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_policy where enabled)
 or exists(select 1 from public.ks_live_checkout_control where enabled)
 or exists(select 1 from public.ks_live_provisioning_attempts where state<>'credentials_ready')
 or exists(select 1 from public.ks_setup_order_queue where livemode and fulfillment_status='awaiting_activation')
 then raise exception 'public_catalog_install_requires_locked_clear_baseline';end if;
end$$;
alter table ks_auto_execution_gateway.dispatch_policy
  add column scope text not null default 'designated_bronze_v1',
  add column public_checkout_enabled boolean not null default false,
  add constraint ks_public_scope_values check (scope in ('designated_bronze_v1','public_catalog_v1')),
  add constraint ks_public_policy_cap check (
    (scope='designated_bronze_v1' and not public_checkout_enabled)
    or (scope='public_catalog_v1' and max_order_units=47000000
        and max_daily_units=47000000 and min_reserve_units>=2000000
        and max_daily_orders between 1 and 3)
  );

-- An immutable capacity reservation precedes every Stripe session, including
-- attempts where the Stripe create/bind response is lost. Never expire a hold
-- from the wall clock alone: unpaid/uncertain attempts require reconciliation.
create table ks_auto_execution_gateway.public_checkout_holds (
  user_id uuid not null,
  request_id uuid not null,
  reseller_id text not null references ks_auto_execution_gateway.dispatch_policy(reseller_id) on delete restrict,
  policy_revision uuid not null,
  package_id text not null,
  package_fingerprint text not null,
  cost_units bigint not null check (cost_units between 1 and 47000000),
  held_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id),
  foreign key(user_id,request_id) references public.ks_live_checkout_requests(user_id,request_id) on delete restrict,
  foreign key(package_id,package_fingerprint,cost_units)
    references ks_auto_execution_gateway.verified_package_catalog(package_id,fingerprint,cost_units) on delete restrict
);
alter table ks_auto_execution_gateway.public_checkout_holds enable row level security;
revoke all on table ks_auto_execution_gateway.public_checkout_holds from public,anon,authenticated,service_role,ks_auto_order_worker;

-- A release is append-only evidence, not deletion or a time-based timeout.
-- Only the server's Stripe read adapter can attest terminal unpaid evidence.
create table ks_auto_execution_gateway.public_checkout_releases (
 user_id uuid not null,request_id uuid not null,checkout_session_id text not null unique,
 verified_at timestamptz not null, released_at timestamptz not null default clock_timestamp(),
 reason text not null check(reason='stripe_expired_unpaid_without_payment_intent'),
 primary key(user_id,request_id),
 foreign key(user_id,request_id) references ks_auto_execution_gateway.public_checkout_holds(user_id,request_id) on delete restrict
);
alter table ks_auto_execution_gateway.public_checkout_releases enable row level security;
revoke all on table ks_auto_execution_gateway.public_checkout_releases from public,anon,authenticated,service_role,ks_auto_order_worker;

-- The server only calls this after verified customer identity. The response
-- remains server-side. Limit to three expired bound holds on each checkout.
-- Include the caller's own previously released request for a safe UI retry.
create function public.ks_public_checkout_recovery_candidates(p_user_id uuid,p_request_id uuid)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('released',(
   select jsonb_build_object('request_id',x.request_id,'checkout_session_id',x.checkout_session_id)
   from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id)=(p_user_id,p_request_id)
 ),'candidates',coalesce((
   select jsonb_agg(to_jsonb(c)) from (
    select r.user_id,r.request_id,r.checkout_session_id,r.tier,r.connections,r.duration_days,r.amount_cents,
      r.customer_email,r.created_epoch,r.expires_epoch
    from ks_auto_execution_gateway.public_checkout_holds h
    join public.ks_live_checkout_requests r using(user_id,request_id)
    where r.livemode and r.kind='new_service' and r.binding_version=1
      and r.checkout_session_id is not null and r.bound_at is not null
      and r.expires_epoch<=extract(epoch from clock_timestamp())
      and not exists(select 1 from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id)=(h.user_id,h.request_id))
      and not exists(select 1 from public.ks_payment_receipts x where x.checkout_session_id=r.checkout_session_id)
      and not exists(select 1 from public.ks_setup_order_queue x where x.checkout_session_id=r.checkout_session_id)
      and not exists(select 1 from ks_auto_execution_gateway.claims x where x.checkout_session_id=r.checkout_session_id)
      and not exists(select 1 from public.ks_live_provisioning_attempts x where x.checkout_session_id=r.checkout_session_id)
    order by (r.user_id=p_user_id) desc,r.expires_epoch,r.checkout_session_id limit 3
   ) c
 ),'[]'::jsonb));
$$;
revoke all on function public.ks_public_checkout_recovery_candidates(uuid,uuid) from public,anon,authenticated,service_role,ks_auto_order_worker;

create function public.ks_release_expired_public_checkout(p_user_id uuid,p_request_id uuid,p_session_id text,p_verified_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.ks_live_checkout_requests%rowtype;h ks_auto_execution_gateway.public_checkout_holds%rowtype; t timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'checkout_recovery_denied';end if;
 -- Same profile -> policy lock order as admission. Recheck all durable state.
 perform 1 from public.profiles where id=p_user_id for update;
 if not found then raise exception 'checkout_recovery_denied';end if;
 select * into h from ks_auto_execution_gateway.public_checkout_holds where (user_id,request_id)=(p_user_id,p_request_id);
 if not found then raise exception 'checkout_recovery_denied';end if;
 perform 1 from ks_auto_execution_gateway.dispatch_policy where reseller_id=h.reseller_id for update;
 if not found then raise exception 'checkout_recovery_denied';end if;
 select * into r from public.ks_live_checkout_requests where (user_id,request_id)=(p_user_id,p_request_id) for update;
 t:=clock_timestamp();
 if not found or r.checkout_session_id is distinct from p_session_id or p_session_id is null
   or r.livemode is distinct from true or r.binding_version is distinct from 1 or r.kind is distinct from 'new_service'
   or r.bound_at is null or r.expires_epoch>extract(epoch from t)
   or p_verified_at is null or p_verified_at>t or p_verified_at<t-interval '30 seconds'
   or r.expires_epoch>extract(epoch from p_verified_at)
   or exists(select 1 from public.ks_payment_receipts x where x.checkout_session_id=p_session_id)
   or exists(select 1 from public.ks_setup_order_queue x where x.checkout_session_id=p_session_id)
   or exists(select 1 from ks_auto_execution_gateway.claims x where x.checkout_session_id=p_session_id)
   or exists(select 1 from public.ks_live_provisioning_attempts x where x.checkout_session_id=p_session_id)
 then raise exception 'checkout_recovery_denied';end if;
 insert into ks_auto_execution_gateway.public_checkout_releases(user_id,request_id,checkout_session_id,verified_at,reason)
 values(p_user_id,p_request_id,p_session_id,p_verified_at,'stripe_expired_unpaid_without_payment_intent')
 on conflict(user_id,request_id) do nothing;
 return jsonb_build_object('request_id',p_request_id,'checkout_session_id',p_session_id);
end $$;
revoke all on function public.ks_release_expired_public_checkout(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role,ks_auto_order_worker;

-- Return only an exact owner-approved selection, and only under a current
-- public policy sponsored by the configured confirmed administrator.
create function ks_auto_execution_gateway.public_catalog_package(
  p_reseller text,p_revision uuid,p_tier text,p_connections integer
) returns setof ks_auto_execution_gateway.verified_package_catalog
language sql set search_path='' as $$
 select v.*
 from ks_auto_execution_gateway.verified_package_catalog v
 join ks_auto_execution_gateway.package_approval a
   on (a.package_id,a.fingerprint,a.cost_units)=(v.package_id,v.fingerprint,v.cost_units)
 join ks_auto_execution_gateway.dispatch_policy p
   on p.reseller_id=a.reseller_id and p.revision=a.policy_revision
 join ks_live_execution_gateway.execution_control e on e.singleton and e.operator_id=p.sponsor_id
 join auth.users u on u.id=p.sponsor_id
 join (values
   ('bronze',1,1,2000,1000000::bigint),('bronze',2,1,3500,2000000),('bronze',3,1,5000,3000000),('bronze',4,1,6500,4000000),('bronze',5,1,8000,5000000),
   ('silver',1,3,4500,3000000),('silver',2,3,7500,5000000),('silver',3,3,11000,8000000),('silver',4,3,14000,10000000),('silver',5,3,17500,12000000),
   ('gold',1,6,6000,6000000),('gold',2,6,10500,11000000),('gold',3,6,15000,15000000),('gold',4,6,19500,19000000),('gold',5,6,24000,24000000),
   ('platinum',1,12,9500,12000000),('platinum',2,12,16500,22000000),('platinum',3,12,23500,31000000),('platinum',4,12,30500,38000000),('platinum',5,12,37500,47000000)
 ) as expected(tier,connections,months,price,cost)
   on (v.tier,v.connections,v.months,v.price_cents,v.cost_units)=(expected.tier,expected.connections,expected.months,expected.price,expected.cost)
 where p.reseller_id=p_reseller and p.revision=p_revision and p.scope='public_catalog_v1'
   and p.enabled and p.valid_until>clock_timestamp() and a.enabled
   and u.email_confirmed_at is not null and u.is_anonymous is false
   and (u.banned_until is null or u.banned_until<=clock_timestamp())
   and v.tier=p_tier and v.connections=p_connections;
$$;
revoke all on function ks_auto_execution_gateway.public_catalog_package(text,uuid,text,integer) from public,anon,authenticated,service_role,ks_auto_order_worker;

-- Count a hold until converted to its one immutable automatic-dispatch ledger row.
-- The daily cap includes unresolved older operations. Balance commitments are
-- conservative: unresolved provider attempts might already have debited.
-- Caller must own the dispatch_policy row lock when acting on this result.
create function ks_auto_execution_gateway.public_catalog_budget(
  p_reseller text,p_exclude_owner uuid default null,p_exclude_request uuid default null
) returns table(used_units numeric,used_orders bigint,outstanding_units numeric)
language sql set search_path='' as $$
 with ledger as (
   select l.cost_units,v.state,l.authorized_at,v.updated_at
   from ks_auto_execution_gateway.dispatch_ledger l
   join public.ks_live_provisioning_attempts v using(attempt_id)
   where l.reseller_id=p_reseller
 ), holds as (
   select h.cost_units
   from ks_auto_execution_gateway.public_checkout_holds h
   join public.ks_live_checkout_requests r using(user_id,request_id)
   where h.reseller_id=p_reseller
     and (h.user_id,h.request_id) is distinct from (p_exclude_owner,p_exclude_request)
     and not exists(select 1 from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id)=(h.user_id,h.request_id))
     and not exists(
       select 1 from ks_auto_execution_gateway.claims c
       join ks_auto_execution_gateway.dispatch_ledger l using(claim_id)
       where c.checkout_session_id=r.checkout_session_id)
 ), combined as (
   select cost_units,state<>'credentials_ready' as outstanding,
     authorized_at>=date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC'
       or state<>'credentials_ready'
       or updated_at>=date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC' as counts_today
   from ledger
   union all select cost_units,true,true from holds
 )
 select coalesce(sum(cost_units) filter(where counts_today),0),count(*) filter(where counts_today),
        coalesce(sum(cost_units) filter(where outstanding),0) from combined;
$$;
revoke all on function ks_auto_execution_gateway.public_catalog_budget(text,uuid,uuid) from public,anon,authenticated,service_role,ks_auto_order_worker;

-- Reuse the exact pre-existing customer restrictions, except the designated
-- one-customer pilot gate. All prior service, CRM links, trials and receipts
-- remain disqualifying. Exact retry only unless prior hold was definitively released.
create function ks_auto_execution_gateway.assert_public_new_owner(p_owner uuid,p_request uuid,p_email text)
returns void language plpgsql set search_path='' as $$
declare p public.profiles%rowtype;
begin
 if p_owner is null or p_request is null or p_email is null then raise exception 'checkout_owner_required';end if;
 select * into p from public.profiles where id=p_owner for update;
 if not found or p.subscription_status is distinct from 'inactive' or p.active_connections is distinct from 0
 or p.subscription_expires_at is not null or p.stripe_checkout_session_id is not null or p.stripe_payment_intent_id is not null
 or lower(btrim(p.email)) is distinct from lower(btrim(p_email))
 or not exists(select 1 from auth.users u where u.id=p_owner and u.email_confirmed_at is not null and u.is_anonymous=false and lower(btrim(u.email))=lower(btrim(p_email)) and (u.banned_until is null or u.banned_until<=clock_timestamp()))
 or public.ks_assert_preview_new_customer(p_owner) is distinct from true
 or exists(select 1 from public.ks_crm_portal_links where user_id=p_owner)
 or exists(select 1 from public.ks_payment_receipts where user_id=p_owner and livemode)
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_releases where user_id=p_owner and request_id=p_request)
 or exists(select 1 from public.ks_live_checkout_requests r where r.user_id=p_owner and r.request_id<>p_request
   and not exists(select 1 from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id)=(r.user_id,r.request_id)))
 then raise exception 'new_service_checkout_requires_review';end if;
end $$;
revoke all on function ks_auto_execution_gateway.assert_public_new_owner(uuid,uuid,text) from public,anon,authenticated,service_role,ks_auto_order_worker;

-- Service-only RPC candidate. The snapshot parameters come from the trusted
-- server-side read adapter, never the customer's request. No caller grant yet.
create function public.ks_reserve_public_new_checkout(
 p_user_id uuid,p_request_id uuid,p_tier text,p_connections integer,p_kind text,p_origin text,p_email text,
 p_reseller text,p_package text,p_fingerprint text,p_cost bigint,p_balance bigint,p_checked_at timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg ks_auto_execution_gateway.dispatch_policy%rowtype;
 pkg ks_auto_execution_gateway.verified_package_catalog%rowtype;
 hold ks_auto_execution_gateway.public_checkout_holds%rowtype;
 budget record; saved jsonb; stamp timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed'
   or p_kind is distinct from 'new_service' or p_origin is distinct from 'https://kristalstream.com'
   or p_connections is null or p_connections not between 1 and 5
 then raise exception 'public_checkout_denied';end if;
 perform ks_auto_execution_gateway.assert_public_new_owner(p_user_id,p_request_id,p_email);
 perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>clock_timestamp()+interval '2 hours' for share;
 if not found then raise exception 'public_checkout_locked';end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=p_reseller for update;
 stamp:=clock_timestamp();
 if not found or cfg.scope is distinct from 'public_catalog_v1' or cfg.enabled is distinct from true
   or cfg.public_checkout_enabled is distinct from true or cfg.valid_until<=stamp+interval '2 hours'
 then raise exception 'public_checkout_locked';end if;
 if p_checked_at is null or p_checked_at>stamp or p_checked_at<stamp-interval '30 seconds'
   or p_balance is null or p_balance<0 or p_balance>1000000000000
 then raise exception 'fresh_provider_quote_required';end if;
 -- Reject a quote taken before a known automatic provider operation changed
 -- state. Unobserved manual reseller use is rechecked again before dispatch.
 if exists(select 1 from ks_auto_execution_gateway.dispatch_ledger l
   join public.ks_live_provisioning_attempts v using(attempt_id)
   where l.reseller_id=p_reseller and (l.authorized_at>=p_checked_at or v.updated_at>=p_checked_at))
 then raise exception 'fresh_provider_quote_required';end if;
 select * into pkg from ks_auto_execution_gateway.public_catalog_package(p_reseller,cfg.revision,p_tier,p_connections);
 if not found or (pkg.package_id,pkg.fingerprint,pkg.cost_units) is distinct from (p_package,p_fingerprint,p_cost)
 then raise exception 'public_package_requires_review';end if;
 select * into hold from ks_auto_execution_gateway.public_checkout_holds where user_id=p_user_id and request_id=p_request_id;
 if found then
  if (hold.reseller_id,hold.policy_revision,hold.package_id,hold.package_fingerprint,hold.cost_units)
      is distinct from (cfg.reseller_id,cfg.revision,pkg.package_id,pkg.fingerprint,pkg.cost_units)
  then raise exception 'public_checkout_hold_changed';end if;
 elsif exists(select 1 from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id) then
  raise exception 'public_checkout_hold_required';
 end if;
 select * into budget from ks_auto_execution_gateway.public_catalog_budget(p_reseller,p_user_id,p_request_id);
 if budget.used_units+pkg.cost_units>cfg.max_daily_units or budget.used_orders>=cfg.max_daily_orders
   or p_balance::numeric<budget.outstanding_units+pkg.cost_units+cfg.min_reserve_units
 then raise exception 'public_checkout_capacity_unavailable';end if;
 saved:=public.ks_reserve_live_checkout_request(p_user_id,p_request_id,p_tier,p_connections,p_kind,p_origin,p_email);
 if saved->>'tier' is distinct from pkg.tier or (saved->>'connections')::integer is distinct from pkg.connections
   or (saved->>'amount_cents')::integer is distinct from pkg.price_cents
   or (saved->>'expires_epoch')::numeric<=extract(epoch from stamp)
 then raise exception 'public_checkout_request_changed';end if;
 insert into ks_auto_execution_gateway.public_checkout_holds(user_id,request_id,reseller_id,policy_revision,package_id,package_fingerprint,cost_units)
 values(p_user_id,p_request_id,cfg.reseller_id,cfg.revision,pkg.package_id,pkg.fingerprint,pkg.cost_units)
 on conflict(user_id,request_id) do nothing;
 return saved;
end $$;
revoke all on function public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz) from public,anon,authenticated,service_role,ks_auto_order_worker;

create function public.ks_bind_public_new_checkout(p_user_id uuid,p_request_id uuid,p_session_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg ks_auto_execution_gateway.dispatch_policy%rowtype;
 r public.ks_live_checkout_requests%rowtype;
 h ks_auto_execution_gateway.public_checkout_holds%rowtype;
 pkg ks_auto_execution_gateway.verified_package_catalog%rowtype;
begin
 select * into r from public.ks_live_checkout_requests where user_id=p_user_id and request_id=p_request_id;
 if not found or r.kind is distinct from 'new_service' or r.return_origin is distinct from 'https://kristalstream.com'
 then raise exception 'public_checkout_denied';end if;
 perform ks_auto_execution_gateway.assert_public_new_owner(p_user_id,p_request_id,r.customer_email);
 perform 1 from ks_auto_execution_gateway.control where singleton and enabled and enabled_until>to_timestamp(r.expires_epoch)+interval '30 minutes' for share;
 if not found then raise exception 'public_checkout_locked';end if;
 select * into h from ks_auto_execution_gateway.public_checkout_holds where user_id=p_user_id and request_id=p_request_id;
 if not found then raise exception 'public_checkout_hold_required';end if;
 select * into cfg from ks_auto_execution_gateway.dispatch_policy where reseller_id=h.reseller_id for update;
 if not found or not cfg.enabled or not cfg.public_checkout_enabled or cfg.scope<>'public_catalog_v1'
 or cfg.revision is distinct from h.policy_revision or cfg.valid_until<=to_timestamp(r.expires_epoch)+interval '30 minutes'
 then raise exception 'public_checkout_locked';end if;
 select * into pkg from ks_auto_execution_gateway.public_catalog_package(h.reseller_id,h.policy_revision,r.tier,r.connections);
 if not found or (pkg.package_id,pkg.fingerprint,pkg.cost_units,pkg.price_cents) is distinct from (h.package_id,h.package_fingerprint,h.cost_units,r.amount_cents)
 then raise exception 'public_package_requires_review';end if;
 return public.ks_bind_live_checkout_request(p_user_id,p_request_id,p_session_id);
end $$;
revoke all on function public.ks_bind_public_new_checkout(uuid,uuid,text) from public,anon,authenticated,service_role,ks_auto_order_worker;
commit;
