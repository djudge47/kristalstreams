insert into public.ks_live_reseller_dispatches(reseller_id,attempt_id,approver_id,approval_hash,approval_expires_at,credit_cost_units,balance_units) values('123','33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222',repeat('b',64),clock_timestamp()+interval '90 seconds',1000000,10000000);
do $$begin
 begin insert into public.ks_setup_review_reseller_slots(reseller_id,claim_id) values('123','44444444-4444-4444-8444-444444444444');raise exception 'legacy_reservation_was_accepted';exception when others then if sqlerrm<>'reseller_reserved_for_other_work' then raise;end if;end;
 raise notice 'PASS: committed new-service reservation excludes existing review path';
end $$;
update public.ks_live_provisioning_attempts set state='dispatching' where attempt_id='33333333-3333-4333-8333-333333333333';
update public.ks_live_provisioning_attempts set state='provider_verified',provider_line_id='987',provider_expires_at=clock_timestamp()+interval '30 days' where attempt_id='33333333-3333-4333-8333-333333333333';
begin;
select public.ks_commit_live_paid_setup('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','ks_native_fixture');
do $$begin
 if (select count(*) from public.iptv_customers)<>1 or (select count(*) from public.iptv_payments)<>1 or (select count(*) from public.ks_live_confirmation_outbox)<>1 then raise exception 'transaction completion failed';end if;
end $$;
rollback;
do $$begin
 if exists(select 1 from public.iptv_customers) or exists(select 1 from public.iptv_payments) or exists(select 1 from public.ks_live_billing_bindings) or exists(select 1 from public.ks_live_confirmation_outbox) or not exists(select 1 from public.ks_live_reseller_dispatches) or (select subscription_status from public.profiles where id='11111111-1111-4111-8111-111111111111') is distinct from 'inactive' then raise exception 'rollback failed';end if;
 raise notice 'PASS: native rollback preserves provider proof and reservation';
end $$;
select public.ks_commit_live_paid_setup('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','ks_native_fixture');
do $$
declare response jsonb; b public.iptv_payments%rowtype;
begin
 if (select count(*) from public.iptv_customers)<>1 or (select count(*) from public.iptv_payments)<>1 or (select count(*) from public.ks_live_billing_bindings)<>1 or (select count(*) from public.ks_live_confirmation_outbox)<>1 or exists(select 1 from public.ks_live_reseller_dispatches) then raise exception 'atomic completion counts mismatch';end if;
 select * into b from public.iptv_payments;
 if b.amount is distinct from 20::numeric or b.reference is distinct from 'cs_live_NativeFixture' or b.payment_method is distinct from 'stripe_checkout' or (select subscription_status from public.profiles where id='11111111-1111-4111-8111-111111111111') is distinct from 'active' or (select subscription_expires_at from public.profiles where id='11111111-1111-4111-8111-111111111111') is distinct from b.period_end or (select fulfillment_status from public.ks_setup_order_queue where checkout_session_id='cs_live_NativeFixture') is distinct from 'setup_complete' or (select activated from public.ks_payment_receipts where checkout_session_id='cs_live_NativeFixture') is distinct from false then raise exception 'activation binding mismatch';end if;
 response:=public.ks_commit_live_paid_setup('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','ks_native_fixture');
 if response->>'replayed' is distinct from 'true' or (select count(*) from public.iptv_payments)<>1 then raise exception 'completion replay failed';end if;
 response:=public.ks_record_paid_checkout('cs_live_NativeFixture','pi_NativeFixture','11111111-1111-4111-8111-111111111111',true,'bronze',1,30,2000,'usd');
 if response->>'order_status' is distinct from 'setup_complete' or response->>'replayed' is distinct from 'true' then raise exception 'receipt replay failed';end if;
 response:=public.ks_read_live_streaming_login('11111111-1111-4111-8111-111111111111','cs_live_NativeFixture',false);
 if response->>'accountId' is distinct from '11111111-1111-4111-8111-111111111111' or response ? 'envelope' or public.ks_read_live_streaming_login('22222222-2222-4222-8222-222222222222','cs_live_NativeFixture',true) is not null then raise exception 'credential ownership failed';end if;
 response:=public.ks_prepare_live_confirmation('cs_live_NativeFixture');
 if response->>'status' is distinct from 'prepared' or response->>'recipient' is distinct from 'native-fixture@example.invalid' or response::text like '%ks_native_fixture%' then raise exception 'email binding failed';end if;
 if public.ks_finish_live_confirmation('cs_live_NativeFixture','fixture_email_id')->>'status' is distinct from 'sent' or public.ks_prepare_live_confirmation('cs_live_NativeFixture')->>'status' is distinct from 'sent' then raise exception 'notification replay failed';end if;
 raise notice 'PASS: native atomic completion, billing, replay, credential ownership and synthetic notification receipt';
end $$;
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
