begin;
\ir ks-live-storage-candidate.sql
\ir ks-live-completion-candidate.sql
\ir ks-live-credential-candidate.sql
\ir ks-live-billing-candidate.sql
\ir ks-live-confirmation-candidate.sql
do $$
declare t text; r text; f text;
begin
 foreach t in array array['ks_live_provisioning_attempts','ks_live_reseller_dispatches','ks_live_paid_fulfillments','ks_live_streaming_logins','ks_live_billing_bindings','ks_live_confirmation_outbox'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relrowsecurity) then raise exception 'Missing RLS: %',t;end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_table_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Unexpected table grant: % %',r,t;end if;
  end loop;
 end loop;
 foreach f in array array['ks_commit_live_paid_setup(uuid,uuid,text)','ks_read_live_streaming_login(uuid,text,boolean)','ks_enqueue_live_confirmation(uuid,text)','ks_prepare_live_confirmation(text)','ks_finish_live_confirmation(text,text)'] loop
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,'public.'||f,'EXECUTE') then raise exception 'Unexpected RPC grant: % %',r,f;end if;
  end loop;
 end loop;
 if not has_column_privilege('service_role','public.ks_live_reseller_dispatches','reseller_id','SELECT') then raise exception 'legacy shared lock missing narrow column grant';end if;
 raise notice 'PASS: RLS and denied browser/service grants preserved';
end $$;

rollback;
