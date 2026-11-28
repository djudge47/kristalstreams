\set ON_ERROR_STOP on
do $$ begin if current_database() <> 'ks_disposable_six_slot_test' or current_setting('server_version_num') <> '150014' then raise exception 'disposable_pg15_database_required'; end if; end $$;
create role ks_slot_fixture_actor;
create table public.ks_preview_reseller_dispatches(reseller_id text primary key);
create table public.ks_setup_review_reseller_slots(reseller_id text primary key);
create table public.ks_crm_renewal_reseller_slots(reseller_id text primary key);
create table public.ks_crm_live_renewal_reseller_slots(reseller_id text primary key);
create table public.ks_crm_order_renewal_reseller_slots(reseller_id text primary key);
create table public.ks_paid_renewal_send_reseller_slots(reseller_id text primary key);
CREATE OR REPLACE FUNCTION public.ks_guard_reseller_reservation_exclusion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_table_schema<>'public' or tg_table_name not in
    ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots',
     'ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots')
    then raise exception 'unsupported_reseller_reservation_table'; end if;
  if tg_op<>'INSERT' then raise exception 'reseller_reservation_is_immutable'; end if;
  if new.reseller_id is null or new.reseller_id !~ '^[1-9][0-9]{0,14}$' then raise exception 'canonical_reseller_reservation_required'; end if;
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'reseller_reservation_requires_read_committed'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0)) then raise exception 'reseller_reservation_busy'; end if;
  if (tg_table_name<>'ks_preview_reseller_dispatches' and exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_setup_review_reseller_slots' and exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_renewal_reseller_slots' and exists(select 1 from public.ks_crm_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_live_renewal_reseller_slots' and exists(select 1 from public.ks_crm_live_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_crm_order_renewal_reseller_slots' and exists(select 1 from public.ks_crm_order_renewal_reseller_slots where reseller_id=new.reseller_id))
    or(tg_table_name<>'ks_paid_renewal_send_reseller_slots' and exists(select 1 from public.ks_paid_renewal_send_reseller_slots where reseller_id=new.reseller_id))
    then raise exception 'reseller_reserved_for_other_work';end if;return new;
end; $function$;

grant select,insert,update,delete on public.ks_preview_reseller_dispatches to ks_slot_fixture_actor;
create trigger guard before insert or update on public.ks_preview_reseller_dispatches for each row execute function public.ks_guard_reseller_reservation_exclusion();
grant select,insert,update,delete on public.ks_setup_review_reseller_slots to ks_slot_fixture_actor;
create trigger guard before insert or update on public.ks_setup_review_reseller_slots for each row execute function public.ks_guard_reseller_reservation_exclusion();
grant select,insert,update,delete on public.ks_crm_renewal_reseller_slots to ks_slot_fixture_actor;
create trigger guard before insert or update on public.ks_crm_renewal_reseller_slots for each row execute function public.ks_guard_reseller_reservation_exclusion();
grant select,insert,update,delete on public.ks_crm_live_renewal_reseller_slots to ks_slot_fixture_actor;
create trigger guard before insert or update on public.ks_crm_live_renewal_reseller_slots for each row execute function public.ks_guard_reseller_reservation_exclusion();
grant select,insert,update,delete on public.ks_crm_order_renewal_reseller_slots to ks_slot_fixture_actor;
create trigger guard before insert or update on public.ks_crm_order_renewal_reseller_slots for each row execute function public.ks_guard_reseller_reservation_exclusion();
grant select,insert,update,delete on public.ks_paid_renewal_send_reseller_slots to ks_slot_fixture_actor;
create trigger guard before insert or update on public.ks_paid_renewal_send_reseller_slots for each row execute function public.ks_guard_reseller_reservation_exclusion();
set role ks_slot_fixture_actor;
do $$ declare a text; b text; n integer:=0; names text[]:=array['ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots']; begin
foreach a in array names loop
 execute format('insert into public.%I values ($1)',a) using '810001';
 foreach b in array names loop
  if a=b then continue; end if;
  begin
   execute format('insert into public.%I values ($1)',b) using '810001';
   raise exception 'unexpected_overlap';
  exception when raise_exception then
   if sqlerrm <> 'reseller_reserved_for_other_work' then raise; end if;
   n:=n+1;
  end;
 end loop;
 execute format('delete from public.%I where reseller_id=$1',a) using '810001';
end loop;
if n<>30 then raise exception 'incomplete_pair_coverage'; end if;
raise notice 'PASS: 30 directed six-slot exclusion pairs';
end $$;
reset role;
