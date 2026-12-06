do $$
declare expected jsonb:='{"ks_assert_preview_new_customer":"b69bf63b1377d54621fd1dc989a13543","ks_guard_preview_paid_customer":"b5b8fa6c028553b26680a46e80700519","ks_guard_receipt_only_activation":"f342f82dfafe7582c202ff1fe6ac384c","ks_guard_reseller_reservation_exclusion":"b925f76eeed9e1b822ef0a8630b57938","ks_guard_setup_order_queue":"0be905970e93a317471c08ced2852a2c","ks_paid_order_route_candidate":"929cf3ae48d157c4766561993e856bbf","ks_record_paid_checkout":"e15b32d20cb7e7daa76556f27eebd2a7"}'; x record; actual text;
begin
 if inet_server_addr() is not null or current_database() !~ '^ks_native_[0-9a-f]{12}$' or current_setting('server_version_num')::int/10000<>15 then raise exception 'local disposable PostgreSQL 15 database required';end if;
 for x in select * from jsonb_each_text(expected) loop
  select md5(replace(pg_get_functiondef(p.oid),chr(13),'')) into actual from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=x.key;
  if actual is distinct from x.value then raise exception 'Restored function differs from production: %',x.key;end if;
 end loop;
 if exists(select 1 from auth.users) or exists(select 1 from public.profiles) or exists(select 1 from public.iptv_customers) or exists(select 1 from public.ks_payment_receipts) or exists(select 1 from public.ks_setup_order_queue) then raise exception 'schema_only_clone_required';end if;
 if to_regclass('public.ks_live_provisioning_attempts') is not null or to_regclass('public.ks_live_confirmation_outbox') is not null then raise exception 'candidate_already_installed';end if;
 raise notice 'PASS: schema-only native clone and seven matching production functions';
end $$;
