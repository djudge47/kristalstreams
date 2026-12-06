begin;
\ir ks-live-storage-candidate.sql
\ir ks-live-completion-candidate.sql
\ir ks-live-credential-candidate.sql
\ir ks-live-billing-candidate.sql
\ir ks-live-confirmation-candidate.sql
\ir ks-live-store-rpc-candidate.sql
\ir ks-live-worker-gateway-candidate.sql
-- Confirm SET ROLE cannot manufacture an actual session identity.
set role ks_live_order_worker;
do $$ begin
 if session_user='ks_live_order_worker' then raise exception 'native_identity_test_invalid';end if;
 begin perform ks_live_execution_gateway.preflight();raise exception 'role_switch_accepted';
 exception when insufficient_privilege then if sqlerrm<>'live_direct_worker_required' then raise;end if;end;
 raise notice 'PASS: native SET ROLE cannot impersonate direct worker session';
end $$;
reset role;
-- Native session authorization emulation is permitted only by the local superuser.
set session authorization ks_live_order_worker;
do $$begin
 if session_user<>'ks_live_order_worker' then raise exception 'native_session_emulation_failed';end if;
 if (ks_live_execution_gateway.preflight()->>'executionEnabled')::boolean is distinct from false then raise exception 'preflight_not_locked';end if;
 begin perform * from public.iptv_customers;raise exception 'crm_access_accepted';exception when insufficient_privilege then null;end;
 begin perform * from public.ks_live_provisioning_attempts;raise exception 'attempt_access_accepted';exception when insufficient_privilege then null;end;
 begin perform ks_live_execution_gateway.invoke(null,null,null,'ks_load_live_provisioning','{}');raise exception 'invoke_access_accepted';exception when insufficient_privilege then null;end;
 raise notice 'PASS: native direct worker only has locked preflight';
end $$;
reset session authorization;
grant execute on function ks_live_execution_gateway.invoke(uuid,uuid,bigint,text,jsonb) to ks_live_order_worker;
set session authorization ks_live_order_worker;
do $$begin
 begin perform ks_live_execution_gateway.invoke(null,null,null,'ks_load_live_provisioning','{}');raise exception 'database_lock_bypassed';
 exception when insufficient_privilege then if sqlerrm<>'live_database_execution_locked' then raise;end if;end;
 raise notice 'PASS: native database lock rejects even temporary execute grant';
end $$;
reset session authorization;
insert into auth.users(id,email,email_confirmed_at,is_anonymous,aud,role) values ('11111111-1111-4111-8111-111111111111','native-fixture@example.invalid',now(),false,'authenticated','authenticated'),('22222222-2222-4222-8222-222222222222','native-admin@example.invalid',now(),false,'authenticated','authenticated');
insert into auth.sessions(id,user_id,not_after,created_at,updated_at) values('55555555-5555-4555-8555-555555555555','22222222-2222-4222-8222-222222222222',now()+interval '1 hour',now(),now());
insert into public.profiles(id,email,full_name,subscription_tier,subscription_status,active_connections,connections_allowed) values('11111111-1111-4111-8111-111111111111','native-fixture@example.invalid','Native fixture','basic','inactive',0,1);
insert into public.ks_setup_purchase_intents(checkout_session_id,user_id,kind,new_service_attested,source,captured_at) values('cs_live_NativeFixture','11111111-1111-4111-8111-111111111111','new_service',true,'authenticated_checkout',now()-interval '1 minute');
select public.ks_record_paid_checkout('cs_live_NativeFixture','pi_NativeFixture','11111111-1111-4111-8111-111111111111',true,'bronze',1,30,2000,'usd');
update ks_live_execution_gateway.execution_control set operator_id='22222222-2222-4222-8222-222222222222',enabled=true;
set session authorization ks_live_order_worker;
do $$
declare u constant uuid:='11111111-1111-4111-8111-111111111111';o constant uuid:='22222222-2222-4222-8222-222222222222';a constant uuid:='33333333-3333-4333-8333-333333333333';s constant uuid:='55555555-5555-4555-8555-555555555555';e bigint:=extract(epoch from clock_timestamp())::bigint+600; v jsonb; x jsonb; c uuid; b jsonb;
begin
 begin perform ks_live_execution_gateway.invoke(u,s,e,'ks_load_live_provisioning','{}');raise exception 'wrong_operator_accepted';exception when insufficient_privilege then if sqlerrm<>'live_database_execution_locked' then raise;end if;end;
 begin perform ks_live_execution_gateway.invoke(o,a,e,'ks_load_live_provisioning','{}');raise exception 'wrong_session_accepted';exception when insufficient_privilege then if sqlerrm<>'live_operator_session_required' then raise;end if;end;
 begin perform ks_live_execution_gateway.invoke(o,s,e-1200,'ks_load_live_provisioning','{}');raise exception 'expired_session_accepted';exception when insufficient_privilege then if sqlerrm<>'live_operator_session_required' then raise;end if;end;
 begin perform ks_live_execution_gateway.invoke(o,s,e,'arbitrary_sql','{}');raise exception 'unknown_operation_accepted';exception when insufficient_privilege then if sqlerrm<>'unsupported_live_gateway_operation' then raise;end if;end;
 raise notice 'PASS: native operator/session/expiry/operation allowlist';
 x:=jsonb_build_object('p_attempt',a,'p_owner',u,'p_session','cs_live_NativeFixture','p_intent','pi_NativeFixture','p_digest',repeat('a',64),'p_reseller','123','p_package','2','p_months',1,'p_connections',1,'p_cost','1000000','p_bouquets',jsonb_build_array(13,14),'p_fingerprint',repeat('c',64),'p_envelope',jsonb_build_object('version',1,'keyId','fixture','iv',repeat('A',16),'tag',repeat('A',22)||'==','ciphertext',repeat('A',64)),'p_username_hash',encode(sha256(convert_to('ks_native_fixture','UTF8')),'hex'));
 if ks_live_execution_gateway.invoke(o,s,e,'ks_reserve_live_provisioning',x) is distinct from 'true'::jsonb then raise exception 'reserve_failed';end if;
 v:=ks_live_execution_gateway.invoke(o,s,e,'ks_load_live_provisioning',jsonb_build_object('p_attempt',a,'p_owner',u));c:=(v->>'claimToken')::uuid;
 if c is null or v->>'state'<>'reserved' or v->'savedReview'->>'packageFingerprint'<>repeat('c',64) then raise exception 'load_failed';end if;
 if ks_live_execution_gateway.invoke(o,s,e,'ks_load_live_provisioning',jsonb_build_object('p_attempt',a,'p_owner',o)) is not null then raise exception 'wrong_owner_accepted';end if;
 raise notice 'PASS: native reservation and owner-bound load';
 b:=jsonb_build_object('p_attempt',a,'p_owner',u,'p_claim',c,'p_digest',repeat('a',64),'p_approver',o,'p_approval_hash',repeat('b',64),'p_expires_at',clock_timestamp()+interval '90 seconds','p_cost','1000000','p_balance','10000000');
 begin perform ks_live_execution_gateway.invoke(o,s,e,'ks_begin_live_provisioning',b||jsonb_build_object('p_approver',u));raise exception 'wrong_approver_accepted';exception when others then if sqlerrm<>'live_approval_operator_changed' then raise;end if;end;
 if ks_live_execution_gateway.invoke(o,s,e,'ks_begin_live_provisioning',b) is distinct from 'true'::jsonb or ks_live_execution_gateway.invoke(o,s,e,'ks_begin_live_provisioning',b) is distinct from 'false'::jsonb then raise exception 'dispatch_claim_failed';end if;
 raise notice 'PASS: native approval binding and duplicate dispatch refusal';
 x:=jsonb_build_object('p_attempt',a,'p_owner',u,'p_claim',c,'p_line','987','p_reseller','123','p_package','2','p_connections',1,'p_bouquets',jsonb_build_array(13,14),'p_expires',clock_timestamp()+interval '30 days');
 if ks_live_execution_gateway.invoke(o,s,e,'ks_verify_live_provisioning',x||jsonb_build_object('p_reseller','999')) is distinct from 'false'::jsonb then raise exception 'wrong_reseller_accepted';end if;
 if ks_live_execution_gateway.invoke(o,s,e,'ks_verify_live_provisioning',x) is distinct from 'true'::jsonb then raise exception 'verification_failed';end if;
 b:=jsonb_build_object('p_attempt_id',a,'p_claim_token',c,'p_owner',u,'p_username','ks_native_fixture');
 begin perform ks_live_execution_gateway.invoke(o,s,e,'ks_commit_live_paid_setup',b||jsonb_build_object('p_owner',o));raise exception 'wrong_completion_owner_accepted';exception when others then if sqlerrm<>'live_completion_owner_required' then raise;end if;end;
 v:=ks_live_execution_gateway.invoke(o,s,e,'ks_commit_live_paid_setup',b);
 if v->>'state' is distinct from 'credentials_ready' then raise exception 'completion_failed';end if;
 v:=ks_live_execution_gateway.invoke(o,s,e,'ks_commit_live_paid_setup',b);
 if v->>'state' is distinct from 'credentials_ready' then raise exception 'replay_failed';end if;
 raise notice 'PASS: native verification, owner-bound completion and replay';
end $$;
reset session authorization;
do $$begin
 if (select count(*) from public.iptv_customers)<>1 or (select count(*) from public.iptv_payments)<>1 or (select count(*) from public.ks_live_confirmation_outbox)<>1 or (select count(*) from public.ks_live_streaming_logins)<>1 or exists(select 1 from public.ks_live_reseller_dispatches) then raise exception 'native_completion_atomicity_failed';end if;
 raise notice 'PASS: single CRM, ledger, credential and email record; reseller lock released';
end $$;
update ks_live_execution_gateway.execution_control set enabled=false;
revoke execute on function ks_live_execution_gateway.invoke(uuid,uuid,bigint,text,jsonb) from ks_live_order_worker;
set session authorization ks_live_order_worker;
do $$begin
 if (ks_live_execution_gateway.preflight()->>'executionEnabled')::boolean is distinct from false then raise exception 'relock_failed';end if;
 begin perform ks_live_execution_gateway.invoke(null,null,null,'ks_load_live_provisioning','{}');raise exception 'relock_bypassed';exception when insufficient_privilege then null;end;
 raise notice 'PASS: native operational permissions relocked';
end $$;
reset session authorization;
rollback;
