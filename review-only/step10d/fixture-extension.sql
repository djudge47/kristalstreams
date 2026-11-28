do $$begin if current_database()<>'ks_disposable_saved_order_test' or current_setting('server_version_num')<>'150014' then raise exception 'disposable_pg15_required';end if;end$$;
alter table public.ks_preview_reseller_dispatches add column attempt_id uuid unique,add column approver_id uuid,add column approval_hash text,add column approval_expires_at timestamptz,add column credit_cost_units numeric,add column balance_units numeric;
create table public.ks_setup_review_completions(claim_id uuid,reseller_id text,utc_day date,checkout_session_id text,before_spent bigint,before_reserved bigint,after_spent bigint,after_reserved bigint);
insert into public.profiles values(fixture_owner(999),'djudge47@gmail.com','inactive',0,null);
CREATE OR REPLACE FUNCTION public.ks_begin_approved_preview_provisioning(p_attempt_id uuid, p_claim_token uuid, p_approver_id uuid, p_approval_hash text, p_approval_expires_at timestamp with time zone, p_credit_cost_units numeric, p_balance_units numeric)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.ks_preview_provisioning_attempts%rowtype; claimed integer;
begin
 select * into a from public.ks_preview_provisioning_attempts where attempt_id=p_attempt_id for update;
 if not found or a.claim_token is distinct from p_claim_token then raise exception 'invalid_attempt_claim'; end if;
 if a.state<>'reserved' then return false; end if;
 -- Administrator authorization belongs to the trusted server caller. This is its audit identity.
 if p_approver_id is null or not exists(select 1 from public.profiles where id=p_approver_id)
   or p_approval_hash is null or p_approval_hash !~ '^[a-f0-9]{64}$'
   or p_approval_expires_at is null or p_approval_expires_at<=clock_timestamp() or p_approval_expires_at>clock_timestamp()+interval '2 minutes'
   or p_credit_cost_units is distinct from a.expected_credits*1000000
   or p_credit_cost_units<>trunc(p_credit_cost_units) or p_balance_units is null
   or p_balance_units<p_credit_cost_units or p_balance_units>1000000000000 or p_balance_units<>trunc(p_balance_units)
 then raise exception 'bounded_credit_approval_required'; end if;
 perform public.ks_assert_preview_new_customer(a.user_id);
 insert into public.ks_preview_reseller_dispatches(reseller_id,attempt_id,approver_id,approval_hash,approval_expires_at,credit_cost_units,balance_units)
 values(a.reseller_id,a.attempt_id,p_approver_id,p_approval_hash,p_approval_expires_at,p_credit_cost_units,p_balance_units)
 on conflict do nothing;
 get diagnostics claimed=row_count;
 if claimed<>1 then return false; end if;
 update public.ks_preview_provisioning_attempts set state='dispatching' where attempt_id=a.attempt_id;
 return true;
end; $function$;

CREATE OR REPLACE FUNCTION public.ks_guard_preview_dispatch_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin

 if not exists(
  select 1
  from public.ks_preview_provisioning_attempts a
  join public.ks_preview_paid_fulfillments f
  using(attempt_id)
  where a.attempt_id=old.attempt_id
  and a.state='credentials_ready'
 )
 then
  raise exception 'unresolved_dispatch_remains_locked';
 end if;

 return old;

end;
$function$;

create trigger ks_guard_preview_dispatch_release before delete on public.ks_preview_reseller_dispatches for each row execute function public.ks_guard_preview_dispatch_release();
create trigger ks_reseller_reservation_exclusion before insert or update on public.ks_preview_reseller_dispatches for each row execute function public.ks_guard_reseller_reservation_exclusion();
CREATE OR REPLACE FUNCTION public.ks_guard_setup_review_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op='DELETE' then
    if tg_table_name='ks_setup_review_reseller_slots' and exists(
      select 1 from public.ks_setup_review_completions s
      join public.ks_setup_review_budgets b on b.reseller_id=s.reseller_id and b.utc_day=s.utc_day
      join public.ks_setup_order_queue q on q.checkout_session_id=s.checkout_session_id
      where s.claim_id=old.claim_id and s.reseller_id=old.reseller_id
        and b.spent_units=s.after_spent and b.reserved_units=s.after_reserved
        and q.fulfillment_status='setup_complete') then return old; end if;
    raise exception 'setup_review_history_cannot_be_deleted';
  end if;
  if tg_table_name='ks_setup_review_policies' then
    if (to_jsonb(new)-'revoked_at') is distinct from (to_jsonb(old)-'revoked_at')
      or old.revoked_at is not null or new.revoked_at is null then raise exception 'setup_review_policy_is_immutable'; end if;
  elsif tg_table_name='ks_setup_review_budgets' then
    if (to_jsonb(new)-array['reserved_units','spent_units']) is distinct from (to_jsonb(old)-array['reserved_units','spent_units']) then
      raise exception 'setup_review_budget_cannot_be_reset';
    end if;
    if new.spent_units=old.spent_units and new.reserved_units>=old.reserved_units then return new; end if;
    if not exists(select 1 from public.ks_setup_review_completions s
      join public.ks_setup_order_queue q using(checkout_session_id)
      where s.reseller_id=old.reseller_id and s.utc_day=old.utc_day
        and (s.before_spent,s.before_reserved,s.after_spent,s.after_reserved)
          =(old.spent_units,old.reserved_units,new.spent_units,new.reserved_units)
        and q.fulfillment_status='setup_complete') then raise exception 'verified_review_settlement_required'; end if;
  else raise exception 'setup_review_binding_is_immutable';
  end if;
  return new;
end;
$function$;

create trigger ks_guard_setup_review_history before delete or update on public.ks_setup_review_reseller_slots for each row execute function public.ks_guard_setup_review_history();
revoke all on function public.ks_begin_approved_preview_provisioning(uuid,uuid,uuid,text,timestamptz,numeric,numeric) from public,anon,authenticated,service_role;
