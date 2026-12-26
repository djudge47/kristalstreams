import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isolatedPostgres} from './native-db.mjs';
import {createRecoveryGatewayStore,createRecoveryResendTransport} from '../_server/ks-confirmation-recovery-integration.js';
import {createConfirmationRecoveryIntegration,recoveryReviewDigest} from '../_server/ks-confirmation-recovery-preview.js';

const db=await isolatedPostgres();
const actor='11111111-1111-4111-8111-111111111111',authSession='22222222-2222-4222-8222-222222222222',owner='33333333-3333-4333-8333-333333333333',customer='44444444-4444-4444-8444-444444444444',payId='55555555-5555-4555-8555-555555555555';
const ref='cs_live_FixtureOnly',intent='pi_FixtureOnly';
const id={actor,session:authSession,exp:Math.floor(Date.now()/1000)+3600};
const env={VERCEL_ENV:'production',KS_CONFIRMATION_RECOVERY_ENABLED:'true',KS_LIVE_EMAIL_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_LIVE_RESEND_API_KEY:'re_FixtureOnly_123456789'};
let sent=0,providerFail=false;
const payment={id:ref,livemode:true,mode:'payment',status:'complete',payment_status:'paid',client_reference_id:owner,currency:'usd',amount_total:2000,amount_subtotal:2000,
 metadata:{user_id:owner,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:intent,livemode:true,status:'succeeded',currency:'usd',amount:2000,amount_received:2000,
 latest_charge:{id:'ch_Fixture',livemode:true,payment_intent:intent,amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
let n=0;
const check=async(name,f)=>{await f();n++;console.log('PASS '+name);};
try {
 // Synthetic upstream tables + bounded stubs for the two already-installed read functions and original receipt saver.
 // No production credentials, customer data, network, or production SQL connection.
 await db.admin.query(`
 create role anon; create role authenticated; create role service_role; create role authenticator;
 create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
 create table public.ks_live_checkout_control(singleton boolean primary key,enabled boolean);
 create table public.ks_live_confirmation_outbox(checkout_session_id text primary key,user_id uuid,recipient text,first_attempt_at timestamptz,sent_at timestamptz,provider_email_id text);
 create table public.ks_payment_receipts(checkout_session_id text primary key,user_id uuid,payment_intent_id text,amount_cents int,tier text,connections int,livemode boolean,activated boolean,currency text);
 create table public.ks_live_billing_bindings(checkout_session_id text primary key,user_id uuid,payment_intent_id text,amount_cents int,currency text,service_expires_at timestamptz,customer_id uuid,payment_id uuid);
 create table public.iptv_customers(id uuid primary key,email text,account_status text,payment_status text,trial boolean,expiration_at timestamptz,connections_allowed int);
 create table public.ks_crm_portal_links(customer_id uuid,user_id uuid,email_at_link text,confirmed_at_link timestamptz);
 create table public.iptv_payments(id uuid primary key,customer_id uuid,payment_status text,payment_method text,reference text,amount numeric);
 create table public.fixture_upstream(ready boolean,login boolean);
 create function public.ks_read_verified_live_payment_status(uuid,text,text,integer,text,integer) returns jsonb language sql stable as $$ select jsonb_build_object('state',case when ready then 'setup_complete' else 'requires_review' end) from public.fixture_upstream $$;
 create function public.ks_read_live_streaming_login(uuid,text,boolean) returns jsonb language sql stable as $$ select case when login then '{"eligible":true}'::jsonb else null end from public.fixture_upstream $$;
 create function public.ks_finish_live_confirmation(p_session text,p_email_id text) returns jsonb language plpgsql as $$
 begin update public.ks_live_confirmation_outbox set sent_at=clock_timestamp(),provider_email_id=p_email_id
 where checkout_session_id=p_session and sent_at is null and provider_email_id is null;
 if not found then raise exception 'existing_acceptance';end if;return jsonb_build_object('status','sent');end $$;
 insert into public.ks_live_checkout_control values(true,false);
 insert into public.fixture_upstream values(true,true);
 `);
 await db.admin.query("insert into auth.users values($1,'admin@example.invalid',now(),false,null),($2,'fixture@example.invalid',now(),false,null)",[actor,owner]);
 await db.admin.query("insert into auth.sessions values($1,$2,now()+interval '2 hours')",[authSession,actor]);
 await db.admin.query("insert into public.ks_live_confirmation_outbox values($1,$2,'fixture@example.invalid',now()-interval '7 days',null,null)",[ref,owner]);
 await db.admin.query("insert into public.ks_payment_receipts values($1,$2,$3,2000,'bronze',1,true,false,'usd')",[ref,owner,intent]);
 await db.admin.query("insert into public.ks_live_billing_bindings values($1,$2,$3,2000,'usd',date_trunc('milliseconds',now()+interval '20 days'),$4,$5)",[ref,owner,intent,customer,payId]);
 await db.admin.query("insert into public.iptv_customers select $1,'fixture@example.invalid','active','paid',false,service_expires_at,1 from public.ks_live_billing_bindings",[customer]);
 await db.admin.query("insert into public.ks_crm_portal_links select $1,$2,email,email_confirmed_at from auth.users where id=$2",[customer,owner]);
 await db.admin.query("insert into public.iptv_payments values($1,$2,'paid','stripe_checkout',$3,20)",[payId,customer,ref]);
 await db.admin.query(await readFile(new URL('../sql/ks-confirmation-recovery-integration-candidate.sql',import.meta.url),'utf8'));
 const pre=(await db.admin.query("select enabled,has_schema_privilege('ks_confirmation_recovery_worker','ks_confirmation_recovery','USAGE') as usage,has_function_privilege('ks_confirmation_recovery_worker','ks_confirmation_recovery.claim_order(uuid,uuid,bigint,text,text)','EXECUTE') as exec from ks_confirmation_recovery.control")).rows[0];
 await check('migration remains locked with no worker permissions',async()=>assert.deepEqual(pre,{enabled:false,usage:false,exec:false}));
 // ENABLE IN DISPOSABLE FIXTURE ONLY.
 await db.admin.query(`alter role ks_confirmation_recovery_worker login;grant usage on schema ks_confirmation_recovery to ks_confirmation_recovery_worker;
 grant execute on function ks_confirmation_recovery.read_order(uuid,uuid,bigint,text),ks_confirmation_recovery.approve_order(uuid,uuid,bigint,text,jsonb,text,text),ks_confirmation_recovery.claim_order(uuid,uuid,bigint,text,text),ks_confirmation_recovery.finish_order(uuid,uuid,bigint,text,uuid,text),ks_confirmation_recovery.uncertain_order(uuid,uuid,bigint,text,uuid) to ks_confirmation_recovery_worker;`);
 const c1=await db.connect('ks_confirmation_recovery_worker'),c2=await db.connect('ks_confirmation_recovery_worker');
 const store=client=>createRecoveryGatewayStore({client,identity:id,revalidate:async()=>id});
 const s1=store(c1),s2=store(c2);
 await check('disabled control denies worker',async()=>await assert.rejects(s1.read(ref),/confirmation_recovery_locked/));
 await db.admin.query('update ks_confirmation_recovery.control set enabled=true,operator_id=$1',[actor]);
 await check('worker cannot read customer or audit tables directly',async()=>{
  await assert.rejects(c1.query('select * from public.iptv_customers'),/permission denied/);
  await assert.rejects(c1.query('select * from ks_confirmation_recovery.dispatches'),/permission denied/);
 });
 await check('open checkout locks recovery independently',async()=>{await db.admin.query('update public.ks_live_checkout_control set enabled=true');await assert.rejects(s1.read(ref),/confirmation_recovery_locked/);await db.admin.query('update public.ks_live_checkout_control set enabled=false');});
 const timestamp=(await db.admin.query('select first_attempt_at from public.ks_live_confirmation_outbox')).rows[0].first_attempt_at.toISOString();
 const approve=async()=>{const {record}=await s1.read(ref);assert.ok(record);const digest=recoveryReviewDigest(record);assert.equal(await s1.approve(ref,record,digest,'reviewed_no_acceptance_found'),true);};
 const transport=createRecoveryResendTransport({env,fetchImpl:async(url,opts)=>{sent++;assert.equal(url,'https://api.resend.com/emails');assert.equal(opts.redirect,'error');assert.match(opts.headers['Idempotency-Key'],/^ks-confirmation-recovery\/v1\//);assert.equal(JSON.parse(opts.body).to[0],'fixture@example.invalid');if(providerFail)throw Error('fixture uncertain');return {ok:true,json:async()=>({id:'fixture_resend_acceptance'})};}});
 const run=st=>createConfirmationRecoveryIntegration({env,store:st,payments:{retrieve:async()=>structuredClone(payment)},transport})(ref);
 await check('without explicit review no send',async()=>{assert.equal((await run(s1)).status,'requires_review');assert.equal(sent,0);});
 await approve();
 await check('snapshot changes invalidate approved review',async()=>{
  await db.admin.query("update public.iptv_customers set email='changed@example.invalid'");assert.equal((await run(s1)).status,'requires_review');assert.equal(sent,0);
  await db.admin.query("update public.iptv_customers set email='fixture@example.invalid'");
 });
 await check('upstream order or login becoming ineligible fails closed',async()=>{
  for(const col of ['ready','login']){await db.admin.query('update public.fixture_upstream set '+col+'=false');assert.equal((await run(s1)).status,'requires_review');await db.admin.query('update public.fixture_upstream set '+col+'=true');}assert.equal(sent,0);
 });
 await check('two independent sessions send at most once, save receipt atomically',async()=>{
  const results=await Promise.all([run(s1),run(s2)]);assert.equal(results.filter(x=>x.status==='accepted').length,1);assert.equal(sent,1);
  const status=(await db.admin.query('select d.state,d.provider_id,o.provider_email_id,o.first_attempt_at from ks_confirmation_recovery.dispatches d join public.ks_live_confirmation_outbox o on o.checkout_session_id=d.session_id')).rows[0];
  assert.equal(status.state,'accepted');assert.equal(status.provider_id,status.provider_email_id);assert.equal(status.first_attempt_at.toISOString(),timestamp);
  assert.equal((await run(s2)).status,'accepted');assert.equal(sent,1);
 });
 await check('normal transport rejects production-disabled environment and malformed payload',async()=>{
  const disabled=createRecoveryResendTransport({env:{...env,KS_CONFIRMATION_RECOVERY_ENABLED:'false'},fetchImpl:async()=>{throw Error('network must not be used');}});
  await assert.rejects(disabled.send({}),/transport_locked/);await assert.rejects(transport.send({}),/transport_locked/);assert.equal(sent,1);
 });
 // Reset only the disposable synthetic fixture to exercise independent failure cases.
 const resetFixture=async()=>{
  await db.admin.query("truncate ks_confirmation_recovery.dispatches,ks_confirmation_recovery.reviews;update public.ks_live_confirmation_outbox set sent_at=null,provider_email_id=null");
  await approve();
 };
 await check('lost provider response locks the durable claim without a replay',async()=>{
  await resetFixture();providerFail=true;const prior=sent;
  assert.equal((await run(s1)).status,'requires_review');providerFail=false;
  assert.equal((await run(s2)).status,'requires_review');assert.equal(sent,prior+1);
  assert.equal((await db.admin.query('select state from ks_confirmation_recovery.dispatches')).rows[0].state,'uncertain');
  assert.equal((await db.admin.query('select sent_at from public.ks_live_confirmation_outbox')).rows[0].sent_at,null);
 });
 await check('lost receipt write locks the durable claim without a replay',async()=>{
  await resetFixture();const prior=sent;
  assert.equal((await run({...s1,finish:async()=>{throw Error('fixture lost acknowledgement');}})).status,'requires_review');
  assert.equal((await run(s2)).status,'requires_review');assert.equal(sent,prior+1);
  assert.equal((await db.admin.query('select state from ks_confirmation_recovery.dispatches')).rows[0].state,'uncertain');
 });
 await check('revoked auth session denies gateway',async()=>{
  await db.admin.query('delete from auth.sessions where id=$1',[authSession]);
  await assert.rejects(s1.read(ref),/confirmation_recovery_locked/);
 });
 console.log('PASS '+n+' native integration checks; synthetic upstream read/receipt contracts, no live endpoints');
}finally{await db.close();}
