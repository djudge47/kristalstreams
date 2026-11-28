-- Load only after draft guard is installed in disposable database.
create trigger ks_setup_review_claim_guard before insert or delete or update on public.ks_setup_review_claims for each row execute function public.ks_guard_setup_review_claim();
create function fixture_owner(n int) returns uuid language sql immutable as $$select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function fixture_policy(n int) returns uuid language sql immutable as $$select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function fixture_request(n int) returns uuid language sql immutable as $$select ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
insert into auth.users values(fixture_owner(999),'djudge47@gmail.com',now(),false);
create function fixture(n int,scoped boolean,historical boolean) returns void language plpgsql as $$
declare u uuid:=fixture_owner(n); p uuid:=fixture_policy(n); ref text:='cs_test_Fixture'||n; pi text:='pi_Fixture'||n; email text:='fixture'||n||'@example.invalid'; paid timestamptz:=clock_timestamp()-interval '2 minutes'; approval timestamptz;
begin
 approval:=case when historical then clock_timestamp()-interval '1 second' else paid-interval '1 minute' end;
 insert into auth.users values(u,email,paid-interval '1 hour',false);
 insert into public.profiles values(u,email,'inactive',0,null);
 insert into public.ks_payment_receipts values(ref,pi,u,false,'bronze',1,30,2000,'usd',false,null,paid);
 insert into public.ks_setup_order_queue values(ref,pi,u,false,'bronze',1,30,2000,'usd','awaiting_activation',paid);
 insert into public.ks_setup_purchase_intents values(ref,u,'new_service',true,'authenticated_checkout',paid-interval '1 second');
 insert into public.ks_checkout_requests values(ref,u,fixture_request(n),'https://kristalstreams-fixture-djudge47-7683s-projects.vercel.app',1,false,'new_service','bronze',1,30,2000,'usd',paid-interval '1 second',floor(extract(epoch from paid-interval '30 seconds')),floor(extract(epoch from paid+interval '30 minutes')),email);
 insert into public.ks_paid_order_routes values(ref,u,pi,false,'new_service','new_service_review','new_service_requested',null,null,paid);
 insert into public.ks_setup_review_policies values(p,'preview',(8000+n)::text,'review-only',repeat('a',64),approval,approval+interval '20 minutes',1000000,1000000,1000000,null);
 insert into public.ks_setup_review_packages values(p,'bronze',1,'2',repeat('b',64),1000000);
 if scoped then
 insert into ks_recovery_review_private.saved_order_review_authorizations values(p,ref,u,pi,fixture_request(n),'https://kristalstreams-fixture-djudge47-7683s-projects.vercel.app',fixture_owner(999),lpad(to_hex(n),64,'0'),(8000+n)::text,'2',repeat('b',64),approval,approval+interval '20 minutes');
 end if;
end$$;
create function try_claim(n int,pn int,cost bigint default 1000000,balance bigint default 22000000,stamp timestamptz default clock_timestamp()) returns jsonb language sql as $$
 select public.ks_reserve_setup_review('cs_test_Fixture'||n,fixture_owner(n),fixture_policy(pn),repeat('a',64),'preview',(8000+pn)::text,'2',repeat('b',64),cost,balance,(clock_timestamp() at time zone 'UTC')::date,stamp,repeat('c',64))
$$;
create function expect_failure(statement text,message text) returns void language plpgsql as $$
begin begin execute statement; raise exception using errcode='ZX001',message='expected rejection missing'; exception when sqlstate 'P0001' then if sqlerrm<>message then raise;end if;end;end$$;
do $test$ declare x jsonb; y jsonb; stamp timestamptz;begin
 perform fixture(1,false,true);
 perform expect_failure('select try_claim(1,1)','current_review_policy_required');
 raise notice 'PASS: historical receipt without explicit prospective scope rejected';
 perform fixture(2,true,true);
 stamp:=clock_timestamp(); x:=try_claim(2,2,1000000,22000000,stamp);
 assert x->>'state'='reserved_for_review' and x->>'may_dispatch'='false' and x->>'replayed'='false';
 y:=try_claim(2,2,1000000,22000000,stamp);
 assert y->>'claim_id'=x->>'claim_id' and y->>'replayed'='true' and y->>'may_dispatch'='false';
 assert (select reserved_units from public.ks_setup_review_budgets where reseller_id='8002')=1000000;
 assert (select spent_units from public.ks_setup_review_budgets where reseller_id='8002')=0;
 assert (select count(*) from public.ks_setup_review_reseller_slots where reseller_id='8002')=1;
 raise notice 'PASS: authorized historical receipt reserves once; replay does not spend or dispatch';
 perform fixture(3,false,true);
 perform expect_failure('select try_claim(3,2)','saved_order_authorization_binding_required');
 raise notice 'PASS: scope cannot authorize another order or owner';
 perform fixture(4,true,true);
 update public.ks_paid_order_routes set destination='manual_review',reason='review_requested' where checkout_session_id='cs_test_Fixture4';
 perform expect_failure('select try_claim(4,4)','saved_order_authorization_binding_required');
 raise notice 'PASS: manual review route rejected';
 perform fixture(5,true,true);
 update public.ks_checkout_requests set request_id=fixture_request(500) where checkout_session_id='cs_test_Fixture5';
 perform expect_failure('select try_claim(5,5)','saved_order_authorization_binding_required');
 raise notice 'PASS: changed checkout request rejected';
 perform fixture(6,true,true);
 perform expect_failure('select try_claim(6,6,500000)','saved_order_authorization_binding_required');
 raise notice 'PASS: changed credit cost rejected';
 perform fixture(7,true,true);
 perform expect_failure('select try_claim(7,7,1000000,1000000)','review_credit_reserve_required');
 raise notice 'PASS: insufficient reserve rejects atomically';
 perform fixture(8,true,true);
 insert into public.ks_crm_renewal_reseller_slots values('8008');
 begin perform try_claim(8,8);raise exception using errcode='ZX001',message='overlap accepted';exception when sqlstate 'P0001' then if sqlerrm not like '%reseller%reserved%' and sqlerrm not like '%reseller%reservation%' then raise;end if;end;
 raise notice 'PASS: competing renewal reservation blocks saved-order claim';
 perform fixture(9,false,false);
 x:=try_claim(9,9);assert x->>'state'='reserved_for_review' and x->>'may_dispatch'='false';
 raise notice 'PASS: ordinary prospective policy still works';
 perform fixture(10,true,true);
 perform expect_failure('update ks_recovery_review_private.saved_order_review_authorizations set expires_at=expires_at+interval ''1 second'' where policy_id=fixture_policy(10)','saved_order_authorization_is_immutable');
 raise notice 'PASS: authorization immutable';
 assert not has_table_privilege('anon','ks_recovery_review_private.saved_order_review_authorizations','select');
 assert not has_table_privilege('authenticated','ks_recovery_review_private.saved_order_review_authorizations','insert');
 assert not has_table_privilege('service_role','ks_recovery_review_private.saved_order_review_authorizations','insert');
 assert not exists(select 1 from public.ks_setup_review_claims where user_id not in (fixture_owner(2),fixture_owner(9)));
 assert not exists(select 1 from public.ks_preview_provisioning_attempts);
 assert not exists(select 1 from public.ks_preview_reseller_dispatches);
 raise notice 'PASS: browser and service roles cannot create scopes; no attempt or dispatch created';
end $test$;
