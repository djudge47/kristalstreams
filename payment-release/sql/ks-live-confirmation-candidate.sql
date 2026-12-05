-- Candidate only; apply after verified billing candidate. No production grants.
create table public.ks_live_confirmation_outbox(
 checkout_session_id text primary key references public.ks_live_billing_bindings(checkout_session_id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 recipient text not null check(length(recipient)<=254),
 payload jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 first_attempt_at timestamptz,
 sent_at timestamptz,
 provider_email_id text unique,
 check((sent_at is null and provider_email_id is null) or (sent_at is not null and provider_email_id is not null and first_attempt_at is not null))
);
alter table public.ks_live_confirmation_outbox enable row level security;
revoke all on public.ks_live_confirmation_outbox from public,anon,authenticated,service_role;
create function public.ks_guard_live_confirmation_outbox() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'confirmation_history_immutable'; end if;
 if tg_op='UPDATE' then
  if (to_jsonb(new)-array['first_attempt_at','sent_at','provider_email_id']) is distinct from (to_jsonb(old)-array['first_attempt_at','sent_at','provider_email_id'])
    or (old.first_attempt_at is not null and old.first_attempt_at is distinct from new.first_attempt_at)
    or old.sent_at is not null then raise exception 'confirmation_history_immutable';end if;
 end if;
 return new;
end; $$;
create trigger ks_confirmation_history before update or delete on public.ks_live_confirmation_outbox for each row execute function public.ks_guard_live_confirmation_outbox();
create function public.ks_enqueue_live_confirmation() returns trigger language plpgsql security invoker set search_path='' as $$
declare b public.ks_live_billing_bindings%rowtype; r public.ks_payment_receipts%rowtype; u record; a public.ks_live_provisioning_attempts%rowtype; link record; msg text;
begin
 select * into b from public.ks_live_billing_bindings where user_id=new.id and checkout_session_id=new.stripe_checkout_session_id;
 if not found then return new;end if;
 if exists(select 1 from public.ks_live_confirmation_outbox where checkout_session_id=b.checkout_session_id) then return new;end if;
 select * into r from public.ks_payment_receipts where checkout_session_id=b.checkout_session_id;
 select * into a from public.ks_live_provisioning_attempts where attempt_id=b.attempt_id;
 select email,email_confirmed_at,is_anonymous into u from auth.users where id=b.user_id;
 select k.email_at_link,k.confirmed_at_link,k.user_id into link from public.ks_crm_portal_links k where k.customer_id=b.customer_id;
 if not found or new.subscription_status is distinct from 'active' or new.subscription_tier is distinct from r.tier
 or new.subscription_expires_at is distinct from b.service_expires_at or new.connections_allowed is distinct from r.connections
 or new.stripe_payment_intent_id is distinct from b.payment_intent_id or r.livemode is distinct from true or r.user_id is distinct from new.id
 or a.state is distinct from 'credentials_ready' or b.service_expires_at<=clock_timestamp()
 or u.is_anonymous is distinct from false or u.email_confirmed_at is null or link.user_id is distinct from new.id
 or link.email_at_link is distinct from lower(btrim(u.email)) or link.confirmed_at_link is distinct from u.email_confirmed_at
 or lower(btrim(new.email)) is distinct from lower(btrim(u.email))
 or coalesce(u.email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or not exists(select 1 from public.ks_setup_order_queue q where q.checkout_session_id=b.checkout_session_id and q.user_id=b.user_id and q.fulfillment_status='setup_complete')
 then raise exception 'verified_confirmation_binding_required';end if;
 msg:=concat_ws(E'\n','Your Kristal Streams streaming service is ready.','','Package: '||initcap(r.tier),
 'Connections: '||r.connections,'Payment recorded: USD '||to_char(b.amount_cents::numeric/100,'FM999999990.00'),
 'Service expiration (UTC): '||to_char(b.service_expires_at at time zone 'UTC','YYYY-MM-DD HH24:MI'),
 '', 'Sign in to your secure dashboard to retrieve your streaming login: https://www.kristalstream.com/dashboard',
 'Your website password and streaming player login are separate. Do not share your credentials.',
 'Need help? Visit https://www.kristalstream.com/support. Do not pay again for this order.');
 insert into public.ks_live_confirmation_outbox(checkout_session_id,user_id,recipient,payload)
 values(b.checkout_session_id,b.user_id,lower(btrim(u.email)),jsonb_build_object('from','Kristal Streams <noreply@kristalstream.com>','to',jsonb_build_array(lower(btrim(u.email))),'subject','Your Kristal Streams service is ready','text',msg));
 return new;
end; $$;
create trigger ks_enqueue_verified_live_confirmation after update of subscription_status,stripe_checkout_session_id on public.profiles for each row execute function public.ks_enqueue_live_confirmation();
create function public.ks_prepare_live_confirmation(p_session text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.ks_live_confirmation_outbox%rowtype; u record; p public.profiles%rowtype;
begin
 select * into o from public.ks_live_confirmation_outbox where checkout_session_id=p_session for update;
 if not found then return jsonb_build_object('status','not_ready');end if;
 if o.sent_at is not null then return jsonb_build_object('status','sent');end if;
 select email,email_confirmed_at,is_anonymous into u from auth.users where id=o.user_id;
 select * into p from public.profiles where id=o.user_id;
 if not found or u.is_anonymous is distinct from false or u.email_confirmed_at is null or lower(btrim(u.email)) is distinct from o.recipient
 or lower(btrim(p.email)) is distinct from o.recipient or p.subscription_status is distinct from 'active'
 or p.subscription_expires_at<=clock_timestamp() or p.stripe_checkout_session_id is distinct from o.checkout_session_id
 or not exists(select 1 from public.ks_live_billing_bindings b join public.ks_crm_portal_links k on k.customer_id=b.customer_id join public.iptv_customers c on c.id=b.customer_id
 where b.checkout_session_id=o.checkout_session_id and b.user_id=o.user_id and k.user_id=o.user_id and k.email_at_link=o.recipient and k.confirmed_at_link=u.email_confirmed_at and c.account_status='active' and c.expiration_at=b.service_expires_at and c.expiration_at>clock_timestamp())
 then return jsonb_build_object('status','requires_review');end if;
 if o.first_attempt_at is null then update public.ks_live_confirmation_outbox set first_attempt_at=clock_timestamp() where checkout_session_id=p_session returning * into o;end if;
 if o.first_attempt_at<=clock_timestamp()-interval '23 hours' then return jsonb_build_object('status','requires_review');end if;
 return jsonb_build_object('status','prepared','reference',o.checkout_session_id,'recipient',o.recipient,'firstAttemptAt',o.first_attempt_at,'payload',o.payload);
end; $$;
create function public.ks_finish_live_confirmation(p_session text,p_email_id text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.ks_live_confirmation_outbox%rowtype;
begin
 if p_email_id is null or p_email_id !~ '^[A-Za-z0-9_-]{1,200}$' then raise exception 'invalid_email_receipt';end if;
 select * into o from public.ks_live_confirmation_outbox where checkout_session_id=p_session for update;
 if not found or o.first_attempt_at is null then raise exception 'confirmation_not_prepared';end if;
 if o.sent_at is not null then if o.provider_email_id is distinct from p_email_id then raise exception 'confirmation_receipt_conflict';end if;
 else update public.ks_live_confirmation_outbox set sent_at=clock_timestamp(),provider_email_id=p_email_id where checkout_session_id=p_session;end if;
 return jsonb_build_object('status','sent','reference',p_session);
end; $$;
revoke all on function public.ks_guard_live_confirmation_outbox(),public.ks_enqueue_live_confirmation(),public.ks_prepare_live_confirmation(text),public.ks_finish_live_confirmation(text,text) from public,anon,authenticated,service_role;
