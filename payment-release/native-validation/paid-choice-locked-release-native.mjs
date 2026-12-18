// Only called within public-rehearsal.mjs's newly initialized loopback fixture.
// No production DB connection, user data, live Stripe or provider requests.
import assert from 'node:assert/strict';
import {assemblePaidChoiceLockedRelease,assemblePaidChoiceLockedRollback} from './assemble-paid-choice-locked-release.mjs';

export async function lockedReleaseRehearsal({native,db,q,verifyLegacy,verifyWorker}){
 const identity=(await q("select current_setting('listen_addresses') as listen,current_database() as db,session_user as role,(select rolsuper from pg_roles where rolname=session_user) as super"))[0];
 assert.deepEqual(identity,{listen:'127.0.0.1',db:'postgres',role:'postgres',super:true});
 await db.exec("create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;set ks.paid_choice_disposable_ack='synthetic-paid-choice-native-v1';create role ks_release_fixture_controller superuser login;create role ks_release_fixture_default_grantee");
 // Simulate Supabase default privileges (including an unexpected role).
 await db.exec("alter default privileges grant execute on functions to anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_release_fixture_default_grantee;alter default privileges grant select,insert,update,delete on tables to service_role,authenticator,ks_release_fixture_default_grantee;alter default privileges grant usage on schemas to authenticator,ks_release_fixture_default_grantee");
 const controller=await native.connect('ks_release_fixture_controller',true);
 await controller.query("alter role postgres nosuperuser createrole bypassrls");
 assert.deepEqual((await q("select rolsuper,rolcreaterole,rolbypassrls from pg_roles where rolname='postgres'"))[0],{rolsuper:false,rolcreaterole:true,rolbypassrls:true});
 const fixtureGuardHash=(await q("select encode(sha256(convert_to(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),'UTF8')),'hex') as hash"))[0].hash;
 const options={fixtureGuardHash};
 const install=await assemblePaidChoiceLockedRelease(options),rollback=assemblePaidChoiceLockedRollback(options);
 const reject=async(sql,pattern)=>{
  await assert.rejects(db.exec(sql),pattern);
  await db.exec('rollback');
 };
 const absent=async()=>assert.equal((await q("select to_regnamespace('ks_paid_choice_private') is null as absent"))[0].absent,true);
 await reject(install,/locked_release_controls_must_be_off/);await absent();
 // The old order is already complete. Freeze simulated admissions/dispatch.
 await db.exec("update ks_auto_execution_gateway.control set enabled=false;update ks_auto_execution_gateway.dispatch_policy set enabled=false,public_checkout_enabled=false");
 await reject(await assemblePaidChoiceLockedRelease({fixtureGuardHash:'0'.repeat(64)}),/locked_release_guard_mismatch/);await absent();
 await db.exec("update public.ks_live_checkout_control set enabled=true");
 await reject(install,/locked_release_controls_must_be_off/);await absent();
 await db.exec("update public.ks_live_checkout_control set enabled=false");
 await db.exec("update ks_live_execution_gateway.execution_control set enabled=true");
 await reject(install,/locked_release_controls_must_be_off/);await absent();
 await db.exec("update ks_live_execution_gateway.execution_control set enabled=false");
 // Snapshot synthetic historical rows and existing routine/trigger metadata;
 // no credentials, hashes, IDs or fixture row contents are printed.
 const legacyTables=['auth.users','public.profiles','public.iptv_customers','public.iptv_payments','public.iptv_customer_activity','public.ks_crm_portal_links','public.ks_payment_receipts','public.ks_setup_order_queue','public.ks_setup_purchase_intents','public.ks_live_checkout_requests','public.ks_live_provisioning_attempts','public.ks_live_streaming_logins','public.ks_live_confirmation_outbox','public.ks_live_reseller_dispatches','ks_auto_execution_gateway.claims','ks_auto_execution_gateway.dispatch_ledger','ks_auto_execution_gateway.public_checkout_holds','ks_auto_execution_gateway.public_checkout_releases'];
 const snapshot=async()=>{
  const rows={};
  for(const name of legacyTables)rows[name]=(await q("select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text,'UTF8')),'hex') digest from "+name+" t"))[0].digest;
  rows.guard=(await q("select encode(sha256(convert_to(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),'UTF8')),'hex') as hash"))[0].hash;
  rows.triggers=(await q("select tgname,pg_get_triggerdef(oid) as definition from pg_trigger where tgrelid='public.ks_live_provisioning_attempts'::regclass and not tgisinternal order by tgname"));
  rows.oldReader=(await q("select pg_get_functiondef(oid) as definition,proacl::text as acl from pg_proc where oid='public.ks_read_verified_live_login(uuid,text,text,integer,text,integer,boolean)'::regprocedure"))[0];
  rows.flags=await q("select enabled,public_checkout_enabled from ks_auto_execution_gateway.dispatch_policy order by reseller_id");
  return rows;
 };
 const before=await snapshot();
 // Enforce a clean-state gate even if controls are off but a dispatch is
 // uncertain: insert a synthetic orphan claim, then remove that fixture.
 await db.exec("insert into ks_auto_execution_gateway.claims(checkout_session_id,payment_intent_id,owner_id) values('cs_live_UnsettledFixture','pi_UnsettledFixture','11111111-1111-4111-8111-111111111111')");
 await reject(install,/locked_release_unsettled_orders/);await absent();
 await db.exec("delete from ks_auto_execution_gateway.claims where checkout_session_id='cs_live_UnsettledFixture'");
 // Existing immutable-history guards may prevent deleting claims; this
 // disposable test uses the baseline fixture tables, not live history.
 assert.deepEqual(await snapshot(),before);
 await db.exec(install);
 assert.deepEqual(await snapshot(),before);
 assert.deepEqual((await q("select (select count(*)::int from ks_paid_choice_private.reservations) reserved,(select count(*)::int from ks_paid_choice_private.activation_bindings) activated"))[0],{reserved:0,activated:0});
 assert.equal((await q("select count(*)::int n from pg_roles where rolname='ks_paid_choice_fixture_reader'"))[0].n,0);
 // Try both public RPC and private read/table as actual app/worker roles.
 for(const role of ['anon','authenticated','service_role','authenticator','ks_auto_order_worker','ks_live_order_worker','ks_saved_order_worker','ks_release_fixture_default_grantee']){
  const actor=role==='ks_auto_order_worker'?await native.connect(role,true):controller;
  if(actor===controller)await controller.query('set role '+role);
  try{
   await assert.rejects(actor.query("select public.ks_read_verified_paid_choice_login(null,null,null,null,null,null,false)"),/permission denied/);
   await assert.rejects(actor.query("select public.ks_reserve_public_new_checkout_with_choice(null,null,null,null,null,null,null,null,null,null,null,null,null,null,null)"),/permission denied/);
   await assert.rejects(actor.query("select * from ks_paid_choice_private.reservations"),/permission denied/);
   await assert.rejects(actor.query("select ks_paid_choice_private.activation_version_for_claim(null)"),/permission denied/);
  }finally{if(actor===controller)await controller.query('reset role');}
 }
 await verifyLegacy();
 await reject(install,/locked_release_requires_clean_objects/);
 // Legacy production worker remains usable if reopened in the synthetic fixture.
 await db.exec("update ks_auto_execution_gateway.control set enabled=true;update ks_auto_execution_gateway.dispatch_policy set enabled=true,public_checkout_enabled=true");
 await verifyWorker();await verifyLegacy();
 await reject(rollback,/locked_release_controls_must_be_off/);
 await db.exec("update ks_auto_execution_gateway.control set enabled=false;update ks_auto_execution_gateway.dispatch_policy set enabled=false,public_checkout_enabled=false");
 // Rollback must not drop admitted or granted objects. Simulate accidental
 // grant to a service role; require complete refusal before restoring lock.
 await db.exec('grant usage on schema ks_paid_choice_private to service_role');
 await reject(rollback,/locked_release_unexpected_acl/);
 await db.exec('revoke usage on schema ks_paid_choice_private from service_role');
 await db.exec(rollback);await absent();
 assert.deepEqual(await snapshot(),before);await verifyLegacy();
 console.log('PASS locked release: non-superuser production-like owner; unsafe controls, guard mismatch and unsettled claims refused; all 8 role boundaries tested including default grants; original records, guard, reader and triggers unchanged; legacy access and worker verified; rollback safe and exact');
}
