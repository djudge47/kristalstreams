create table public.ks_support_notification_outbox (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('new_ticket','customer_reply','resolved')),
 source_id uuid not null, ticket_id uuid not null references public.support_tickets(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 revision timestamptz not null default '-infinity',
 state text not null default 'pending' check(state in ('pending','sending','sent','failed','unknown')),
 created_at timestamptz not null default now(), attempted_at timestamptz, finished_at timestamptz, provider_id text,
 unique(kind,source_id,revision)
);
alter table public.ks_support_notification_outbox enable row level security;
revoke all on public.ks_support_notification_outbox from public,anon,authenticated;
grant select,insert,update on public.ks_support_notification_outbox to service_role;
create function ks_private.recovery_support_queue_notification() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='support_tickets' and tg_op='INSERT' then
   if new.user_id is not null and new.source='website_account' and new.user_id=(select auth.uid()) then
     insert into public.ks_support_notification_outbox(kind,source_id,ticket_id,actor_id) values('new_ticket',new.id,new.id,new.user_id) on conflict do nothing;
   end if;
 elsif tg_table_name='ticket_replies' then
   if not new.is_staff and new.user_id=(select auth.uid()) then
     insert into public.ks_support_notification_outbox(kind,source_id,ticket_id,actor_id) values('customer_reply',new.id,new.ticket_id,new.user_id) on conflict do nothing;
   end if;
 elsif tg_table_name='support_tickets' and tg_op='UPDATE' then
   if new.status='resolved' and old.status is distinct from new.status and new.user_id is not null and (select ks_private.is_crm_admin()) then
     insert into public.ks_support_notification_outbox(kind,source_id,ticket_id,actor_id,revision) values('resolved',new.id,new.id,(select auth.uid()),new.updated_at) on conflict do nothing;
   end if;
 end if;
 return new;
end $$;
revoke all on function ks_private.recovery_support_queue_notification() from public,anon,authenticated;
create trigger ks_recovery_notify_ticket after insert on public.support_tickets for each row execute function ks_private.recovery_support_queue_notification();
create trigger ks_recovery_notify_reply after insert on public.ticket_replies for each row execute function ks_private.recovery_support_queue_notification();
create trigger ks_recovery_notify_resolution after update of status on public.support_tickets for each row execute function ks_private.recovery_support_queue_notification();
create function public.ks_recovery_notification_claim(p_actor uuid,p_kind text,p_source uuid,p_revision timestamptz default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.ks_support_notification_outbox%rowtype; a record; u record; t record; dest text;
begin
 select id,lower(email) as email from auth.users where id=p_actor and email_confirmed_at is not null and is_anonymous is not true into a;
 if not found then raise exception 'confirmed_account_required'; end if;
 perform pg_advisory_xact_lock(8264102202);
 select * into d from public.ks_support_notification_outbox where kind=p_kind and source_id=p_source and actor_id=p_actor and revision=coalesce(p_revision,'-infinity'::timestamptz) for update;
 if not found then raise exception 'notification_not_found'; end if;
 select id,user_id,status,updated_at into t from public.support_tickets where id=d.ticket_id;
 if not found or t.user_id is null then raise exception 'ticket_unavailable'; end if;
 select lower(email) as email into u from auth.users where id=t.user_id and email_confirmed_at is not null and is_anonymous is not true;
 if not found then raise exception 'recipient_unavailable'; end if;
 if d.kind='resolved' then
   if a.email<>'djudge47@gmail.com' then raise exception 'administrator_required'; end if;
   dest:=u.email;
 else
   if t.user_id<>p_actor then raise exception 'owner_required'; end if;
   dest:='support@kristalstream.com';
 end if;
 if d.state<>'pending' then return jsonb_build_object('dispatch',false,'id',d.id,'state',d.state); end if;
 if d.kind='resolved' and (t.status<>'resolved' or t.updated_at<>d.revision) then raise exception 'resolution_changed'; end if;
 if dest is null or dest !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'recipient_invalid'; end if;
 if (select count(*) from public.ks_support_notification_outbox where attempted_at>=now()-interval '1 hour')>=50 or (select count(*) from public.ks_support_notification_outbox where actor_id=p_actor and attempted_at>=now()-interval '1 hour')>=10 then return jsonb_build_object('dispatch',false,'id',d.id,'state','pending'); end if;
 update public.ks_support_notification_outbox set state='sending',attempted_at=now() where id=d.id;
 return jsonb_build_object('dispatch',true,'id',d.id,'state','sending','recipient',dest,'kind',d.kind,'ticketId',d.ticket_id);
end $$;
create function public.ks_recovery_notification_finish(p_id uuid,p_state text,p_provider text default null) returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_state not in ('sent','failed','unknown') or p_state is null or (p_state='sent' and (p_provider is null or length(p_provider)>200)) then raise exception 'invalid_result'; end if;
 update public.ks_support_notification_outbox set state=p_state,provider_id=p_provider,finished_at=now() where id=p_id and state='sending';
 if not found then raise exception 'notification_not_sending'; end if;
end $$;
revoke all on function public.ks_recovery_notification_claim(uuid,text,uuid,timestamptz),public.ks_recovery_notification_finish(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ks_recovery_notification_claim(uuid,text,uuid,timestamptz),public.ks_recovery_notification_finish(uuid,text,text) to service_role;