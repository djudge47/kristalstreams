grant insert(user_id,subject,description,category,priority,status) on public.support_tickets to authenticated;
grant insert(ticket_id,user_id,message,is_staff) on public.ticket_replies to authenticated;
create policy ks_recovery_ticket_create on public.support_tickets for insert to authenticated with check (
 user_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
 and status='open' and priority in ('low','normal','high') and category in ('Technical Issue','Billing','Account','Streaming','Content','Other')
 and char_length(btrim(subject)) between 1 and 200 and char_length(btrim(description)) between 1 and 12000
);
create policy ks_recovery_customer_reply_create on public.ticket_replies for insert to authenticated with check (
 user_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false' and is_staff=false and delivery_status='not_requested'
 and char_length(btrim(message)) between 1 and 4000 and exists(select 1 from public.support_tickets t where t.id=ticket_id and t.user_id=(select auth.uid()))
);