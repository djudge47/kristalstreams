create function test_username(n int) returns text language sql immutable as $$select 'fictional_setup_'||n$$;
create function setup_completed_fixture(n int,verify boolean default true) returns void language plpgsql as $$
begin
 perform fixture(n,true,true);perform try_claim(n,n);
 perform ks_recovery_review_private.prepare_saved_order_attempt((select claim_id from public.ks_setup_review_claims where user_id=fixture_owner(n)),fixture_owner(n),fixture_owner(999),lpad(to_hex(n),64,'0'),fixture_attempt(n),array[13,14],
 '{"version":1,"keyId":"fictional","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'::jsonb,
 encode(extensions.digest(test_username(n),'sha256'),'hex'));
 -- Fresh balance differs from original historical claim evidence.
 perform capture_fixture(n,fixture_owner(999),21000000);perform transfer_fixture(n);
 if verify then perform public.ks_record_preview_provider_result(fixture_attempt(n),(select claim_token from public.ks_preview_provisioning_attempts where attempt_id=fixture_attempt(n)),(900000+n)::text,(8000+n)::text,'2',encode(extensions.digest(test_username(n),'sha256'),'hex'),1,array[13,14],clock_timestamp()+interval '30 days');end if;
end;$$;
create function finish_fixture(n int,username text default null) returns jsonb language sql as $$
 select ks_recovery_review_private.complete_saved_order((select claim_id from public.ks_setup_review_claims where user_id=fixture_owner(n)),fixture_attempt(n),(select claim_token from public.ks_preview_provisioning_attempts where attempt_id=fixture_attempt(n)),fixture_owner(n),coalesce(username,test_username(n)))
$$;
select setup_completed_fixture(40);
do $$declare x jsonb;begin
 x:=finish_fixture(40);
 assert x->>'state'='credentials_ready' and x->>'replayed'='false' and x->>'may_dispatch'='false';
 assert (select count(*) from public.iptv_customers where external_id=900040 and username=test_username(40) and connections_allowed=1 and trial=false and monthly_price=0 and payment_status='preview_test' and iptv_password is null)=1;
 assert (select count(*) from public.ks_preview_streaming_logins where user_id=fixture_owner(40))=1;
 assert (select count(*) from public.ks_preview_paid_fulfillments where user_id=fixture_owner(40) and balance_before_units=21000000)=1;
 assert (select fulfillment_status from public.ks_setup_order_queue where checkout_session_id='cs_test_Fixture40')='setup_complete';
 assert (select fulfillment_status from public.ks_preview_paid_orders where checkout_session_id='cs_test_Fixture40')='setup_complete';
 assert (select spent_units from public.ks_setup_review_budgets where reseller_id='8040')=1000000;
 assert (select reserved_units from public.ks_setup_review_budgets where reseller_id='8040')=0;
 assert not exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id='8040');
 assert (select activated from public.ks_payment_receipts where checkout_session_id='cs_test_Fixture40')=false;
 assert (select subscription_status from public.profiles where id=fixture_owner(40))='inactive';
 raise notice 'PASS: fictional verified provider result atomically completes CRM, login binding, queues and one-credit budget; no live revenue or entitlement';
end$$;
do $$begin
 assert (finish_fixture(40)->>'replayed')='true';
 assert (select count(*) from public.iptv_customers where external_id=900040)=1;
 assert (select spent_units from public.ks_setup_review_budgets where reseller_id='8040')=1000000;
 raise notice 'PASS: committed completion replay makes no duplicate CRM, credential or budget record';
 perform expect_failure('select finish_fixture(40,''wrong_user_name'')','reviewed_completion_binding_changed');
 raise notice 'PASS: changed username rejected even on completed order';
end$$;
select setup_completed_fixture(41,false);
do $$begin
 perform expect_failure('select finish_fixture(41)','saved_provider_verification_required');
 assert not exists(select 1 from public.iptv_customers where external_id=900041);
 assert exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id='8041');
 raise notice 'PASS: missing verified provider result preserves unresolved dispatch';
end$$;
select setup_completed_fixture(42);
insert into public.iptv_customers(external_id,username,source) values(900042,'existing_customer','fixture_existing');
do $$begin
 perform expect_failure('select finish_fixture(42)','crm_identity_conflict');
 assert (select state from public.ks_preview_provisioning_attempts where attempt_id=fixture_attempt(42))='provider_verified';
 assert (select reserved_units from public.ks_setup_review_budgets where reseller_id='8042')=1000000;
 assert not exists(select 1 from public.ks_preview_streaming_logins where user_id=fixture_owner(42));
 raise notice 'PASS: CRM collision rolls back completion and retains reservation';
end$$;
select setup_completed_fixture(43);
do $$begin
 begin
 perform public.ks_commit_preview_paid_setup(fixture_attempt(43),(select claim_token from public.ks_preview_provisioning_attempts where attempt_id=fixture_attempt(43)),test_username(43));
 set constraints all immediate;
 raise exception using errcode='ZX001',message='incomplete settlement unexpectedly accepted';
 exception when sqlstate 'P0001' then if sqlerrm<>'saved_handoff_settlement_incomplete' then raise;end if;end;
 assert not exists(select 1 from public.iptv_customers where external_id=900043);
 assert exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id='8043');
 raise notice 'PASS: direct CRM-only completion fails deferred consistency and rolls back';
end$$;
do $$begin
 assert not has_function_privilege('anon','ks_recovery_review_private.complete_saved_order(uuid,uuid,uuid,uuid,text)','execute');
 assert not has_function_privilege('authenticated','ks_recovery_review_private.complete_saved_order(uuid,uuid,uuid,uuid,text)','execute');
 assert not has_function_privilege('service_role','ks_recovery_review_private.complete_saved_order(uuid,uuid,uuid,uuid,text)','execute');
 raise notice 'PASS: completion not executable by browser or service roles';
end$$;
