-- Fixture-only extension of the production guard. Production unchanged.
do $$begin if current_database()<>'ks_trial_fixture' then raise exception 'fixture_database_required';end if;end$$;
CREATE OR REPLACE FUNCTION public.ks_guard_reseller_reservation_exclusion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_table_schema<>'public' or tg_table_name not in ('ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots','ks_live_reseller_dispatches','ks_trial_self_service_reseller_slots') then raise exception 'unsupported_reseller_reservation_table'; end if;
 if tg_op<>'INSERT' then raise exception 'reseller_reservation_is_immutable'; end if;
 if new.reseller_id is null or new.reseller_id !~ '^[1-9][0-9]{0,14}$' then raise exception 'canonical_reseller_reservation_required'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'reseller_reservation_requires_read_committed'; end if;
 if not pg_try_advisory_xact_lock(hashtextextended('ks-reseller-reservation/v1:'||new.reseller_id,0)) then raise exception 'reseller_reservation_busy'; end if;
 if (tg_table_name<>'ks_preview_reseller_dispatches' and exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_setup_review_reseller_slots' and exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_crm_renewal_reseller_slots' and exists(select 1 from public.ks_crm_renewal_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_crm_live_renewal_reseller_slots' and exists(select 1 from public.ks_crm_live_renewal_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_crm_order_renewal_reseller_slots' and exists(select 1 from public.ks_crm_order_renewal_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_paid_renewal_send_reseller_slots' and exists(select 1 from public.ks_paid_renewal_send_reseller_slots where reseller_id=new.reseller_id))
 or (tg_table_name<>'ks_live_reseller_dispatches' and exists(select 1 from public.ks_live_reseller_dispatches where reseller_id=new.reseller_id)) or (tg_table_name<>'ks_trial_self_service_reseller_slots' and exists(select 1 from public.ks_trial_self_service_reseller_slots where reseller_id=new.reseller_id)) then raise exception 'reseller_reserved_for_other_work'; end if;
 return new;
end; $function$;
-- In production the original seven triggers already exist; here they are fixture copies.
do $$declare t text;begin foreach t in array array['ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots','ks_live_reseller_dispatches','ks_trial_self_service_reseller_slots'] loop execute format('create trigger ks_reseller_reservation_exclusion before insert or update on public.%I for each row execute function public.ks_guard_reseller_reservation_exclusion()',t);end loop;end$$;
revoke all on function public.ks_guard_reseller_reservation_exclusion() from public,anon,authenticated;
grant execute on function public.ks_guard_reseller_reservation_exclusion() to service_role;
