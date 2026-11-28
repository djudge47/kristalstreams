grant update(status) on public.support_tickets to authenticated;
create policy ks_recovery_staff_status on public.support_tickets for update to authenticated using ((select ks_private.is_crm_admin()) and user_id is not null) with check ((select ks_private.is_crm_admin()) and user_id is not null and status in ('open','pending','resolved','closed'));
create policy ks_recovery_staff_reply on public.ticket_replies for insert to authenticated with check ((select ks_private.is_crm_admin()) and user_id=(select auth.uid()) and is_staff=true and delivery_status='not_requested' and char_length(btrim(message)) between 1 and 4000 and exists(select 1 from public.support_tickets t where t.id=ticket_id and t.user_id is not null));
create or replace function ks_private.recovery_ticket_identity() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.user_id is not null and new.user_id=(select auth.uid()) then
  new.customer_email=nullif((select auth.jwt())->>'email','');
  new.source='website_account';
 end if;
 return new;
end $$;
revoke all on function ks_private.recovery_ticket_identity() from public,anon,authenticated;
create trigger ks_recovery_ticket_identity before insert on public.support_tickets for each row execute function ks_private.recovery_ticket_identity();
update public.support_tickets t set customer_email=u.email,source='website_account' from auth.users u where t.user_id=u.id and u.email_confirmed_at is not null and u.is_anonymous is not true and t.customer_email is null;