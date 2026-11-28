-- Runs only in the disposable fixture, after step10b tests.
create function fixture_attempt(n int) returns uuid language sql immutable as $$select ('40000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function prepare_fixture(n int,attempt int,hash text default null,bouquets int[] default array[13,14],envelope jsonb default '{"version":1,"keyId":"fictional","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'::jsonb) returns jsonb language sql as $$
 select ks_recovery_review_private.prepare_saved_order_attempt((select claim_id from public.ks_setup_review_claims where user_id=fixture_owner(n)),fixture_owner(n),fixture_owner(999),coalesce(hash,lpad(to_hex(n),64,'0')),fixture_attempt(attempt),bouquets,envelope,repeat('d',64))
$$;
do $test$ declare x jsonb; y jsonb;begin
 perform fixture(11,true,true);perform try_claim(11,11);
 x:=prepare_fixture(11,11);
 assert x->>'state'='reserved' and x->>'mayDispatch'='false' and x->>'replayed'='false';
 assert (select count(*) from public.ks_preview_paid_orders where checkout_session_id='cs_test_Fixture11')=1;
 assert (select count(*) from public.ks_preview_provisioning_attempts where user_id=fixture_owner(11))=1;
 assert (select reserved_units from public.ks_setup_review_budgets where reseller_id='8011')=1000000;
 assert (select spent_units from public.ks_setup_review_budgets where reseller_id='8011')=0;
 raise notice 'PASS: approved claim prepares matching queue and attempt atomically';
 y:=prepare_fixture(11,11);
 assert y->>'replayed'='true' and y->>'mayDispatch'='false';
 raise notice 'PASS: identical preparation replay returns existing attempt';
 perform expect_failure('select prepare_fixture(11,12)','saved_attempt_conflict');
 raise notice 'PASS: second attempt identity rejected';
 perform expect_failure('select prepare_fixture(11,11,repeat(''e'',64))','saved_attempt_scope_required');
 raise notice 'PASS: changed consent hash rejected';
 perform expect_failure('select prepare_fixture(11,11,null,array[13,15])','saved_attempt_binding_changed');
 raise notice 'PASS: changed bouquet binding rejected on replay';
 perform fixture(12,true,true);perform try_claim(12,12);
 perform expect_failure('select prepare_fixture(12,12,null,array[13,13])','invalid_attempt_binding');
 assert not exists(select 1 from public.ks_preview_paid_orders where checkout_session_id='cs_test_Fixture12');
 assert not exists(select 1 from public.ks_preview_provisioning_attempts where user_id=fixture_owner(12));
 raise notice 'PASS: invalid attempt rolls back newly created legacy queue';
 perform fixture(13,true,true);perform try_claim(13,13);
 update public.ks_paid_order_routes set destination='manual_review' where checkout_session_id='cs_test_Fixture13';
 perform expect_failure('select prepare_fixture(13,13)','saved_attempt_scope_required');
 raise notice 'PASS: altered route stops preparation';
 perform fixture(14,true,true);perform try_claim(14,14);
 delete from public.ks_setup_review_reseller_slots where reseller_id='8014';
 perform expect_failure('select prepare_fixture(14,14)','saved_attempt_review_slot_required');
 raise notice 'PASS: missing reservation stops preparation';
 perform fixture(15,true,true);perform try_claim(15,15);
 update public.ks_setup_review_policies set revoked_at=clock_timestamp() where policy_id=fixture_policy(15);
 perform expect_failure('select prepare_fixture(15,15)','saved_attempt_scope_required');
 raise notice 'PASS: revoked approval policy stops preparation';
 assert not has_function_privilege('anon','ks_recovery_review_private.prepare_saved_order_attempt(uuid,uuid,uuid,text,uuid,integer[],jsonb,text)','execute');
 assert not has_function_privilege('authenticated','ks_recovery_review_private.prepare_saved_order_attempt(uuid,uuid,uuid,text,uuid,integer[],jsonb,text)','execute');
 assert not has_function_privilege('service_role','ks_recovery_review_private.prepare_saved_order_attempt(uuid,uuid,uuid,text,uuid,integer[],jsonb,text)','execute');
 assert not exists(select 1 from public.ks_preview_reseller_dispatches);
 assert not exists(select 1 from public.ks_preview_provisioning_attempts where state<>'reserved');
 raise notice 'PASS: no browser or service permission, dispatch or provider operation';
end $test$;
