create function fixture_handoff(n int) returns void language plpgsql as $$begin perform fixture(n,true,true);perform try_claim(n,n);perform prepare_fixture(n,n);end$$;
create function capture_fixture(n int,approver uuid default fixture_owner(999),balance bigint default 22000000,stamp timestamptz default clock_timestamp(),expiry timestamptz default clock_timestamp()+interval '1 minute') returns uuid language sql as $$
 select ks_recovery_review_private.ks_saved_capture_approval(fixture_request(n),(select claim_id from public.ks_setup_review_claims where user_id=fixture_owner(n)),fixture_attempt(n),approver,lpad(to_hex(n+1000),64,'0'),balance,stamp,expiry,'new_line')
$$;
create function transfer_fixture(n int) returns jsonb language sql as $$select ks_recovery_review_private.ks_saved_transfer(fixture_request(n),(select claim_token from public.ks_preview_provisioning_attempts where attempt_id=fixture_attempt(n)))$$;
do $t$ declare x jsonb;begin
 perform fixture_handoff(20);perform capture_fixture(20);
 x:=transfer_fixture(20);
 assert x->>'would_dispatch'='true' and x->>'may_dispatch'='false' and x->>'replayed'='false';
 assert not exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id='8020');
 assert (select count(*) from public.ks_preview_reseller_dispatches where reseller_id='8020')=1;
 assert (select reserved_units from public.ks_setup_review_budgets where reseller_id='8020')=1000000;
 assert (select spent_units from public.ks_setup_review_budgets where reseller_id='8020')=0;
 raise notice 'PASS: one fictional handoff atomically transfers the slot, preserving reserved budget';
 x:=transfer_fixture(20);
 assert x->>'replayed'='true' and x->>'would_dispatch'='false' and x->>'may_dispatch'='false';
 raise notice 'PASS: replay cannot grant a second fictional dispatch';
 perform fixture_handoff(21);
 perform expect_failure('select capture_fixture(21,fixture_owner(21))','saved_handoff_scope_required');
 raise notice 'PASS: customer cannot approve own provider dispatch';
 perform fixture_handoff(22);
 perform expect_failure('select capture_fixture(22,fixture_owner(999),22000000,clock_timestamp()-interval ''31 seconds'')','saved_fresh_approval_required');
 raise notice 'PASS: stale provider evidence rejected';
 perform fixture_handoff(23);perform capture_fixture(23,fixture_owner(999),1000000);
 perform expect_failure('select transfer_fixture(23)','saved_reserved_budget_required');
 assert exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id='8023');
 assert not exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id='8023');
 raise notice 'PASS: fresh balance below reserve floor rolls back entire transfer';
 perform fixture_handoff(24);perform capture_fixture(24);
 update public.ks_setup_review_policies set revoked_at=clock_timestamp() where policy_id=fixture_policy(24);
 perform expect_failure('select transfer_fixture(24)','saved_current_policy_required');
 raise notice 'PASS: revoked authorization stops handoff';
 perform fixture_handoff(25);perform capture_fixture(25);
 update public.ks_paid_order_routes set destination='manual_review' where checkout_session_id='cs_test_Fixture25';
 perform expect_failure('select transfer_fixture(25)','saved_handoff_scope_required');
 raise notice 'PASS: altered order routing rejected at handoff';
 assert not has_function_privilege('anon','ks_recovery_review_private.ks_saved_transfer(uuid,uuid)','execute') and not has_function_privilege('authenticated','ks_recovery_review_private.ks_saved_transfer(uuid,uuid)','execute') and not has_function_privilege('service_role','ks_recovery_review_private.ks_saved_transfer(uuid,uuid)','execute');
 raise notice 'PASS: no browser or service role execution grant';
end $t$;
-- Separate committed transaction and replay.
select fixture_handoff(26);
select capture_fixture(26);
select transfer_fixture(26);
do $$begin assert (transfer_fixture(26)->>'would_dispatch')='false';raise notice 'PASS: committed replay remains non-dispatching';end$$;
-- Force an expiry before commit with an initially valid approval.
select fixture_handoff(27);
select capture_fixture(27,fixture_owner(999),22000000,clock_timestamp(),clock_timestamp()+interval '2 seconds');
\set ON_ERROR_STOP off
begin;
select transfer_fixture(27);
select pg_sleep(2.1);
commit;
\if :ERROR
\echo Expected deferred commit rejection
\else
\quit 3
\endif
\set ON_ERROR_STOP on
do $$begin assert exists(select 1 from public.ks_setup_review_reseller_slots where reseller_id='8027');
assert not exists(select 1 from public.ks_preview_reseller_dispatches where reseller_id='8027');
assert (select state from public.ks_preview_provisioning_attempts where attempt_id=fixture_attempt(27))='reserved';
raise notice 'PASS: expired approval cannot commit; reservation and attempt restored';end$$;
