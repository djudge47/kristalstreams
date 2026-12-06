import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import Stripe from 'stripe';
import {createVerifiedCheckoutRoute} from '../_server/ks-verified-checkout-route.js';
import {createReleaseCore,wakeAfterVerifiedReceipt} from '../_server/ks-production-webhook.js';
import {createLiveProvisioningReview} from '../_server/ks-live-provisioning-review.js';
import {createProductionExecutionStore} from '../_server/ks-live-execution-store.js';
import {createProductionAutomaticRuntime} from '../_server/ks-auto-production-runtime.js';
import {createLivePaymentStatus} from '../_server/ks-live-payment-status.js';
import {createVerifiedLiveCredentialReader} from '../_server/ks-verified-live-credential.js';
import {createProductionConfirmationSender} from '../_server/ks-live-confirmation-sender.js';
import {createHash,createHmac,randomUUID} from 'node:crypto';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
import {getPlan} from '../_server/ks-payment-validation.js';
// Native disposable database adapter injected by local runner; all external services synthetic.
export async function testCompleteAutomaticPurchase(db,{tier='bronze',connections=1}={}){
const selected=getPlan(tier,connections),revision='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const uid='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222',aid='33333333-3333-4333-8333-333333333333',claim='44444444-4444-4444-8444-444444444444',sid='cs_live_CompletionFixture',username='ks_fixture_user',hash=createHash('sha256').update(username).digest('hex');
const read=(s)=>readFile(new URL('../sql/'+s,import.meta.url),'utf8');
const q=async(s)=>(await db.query(s)).rows;
const commit=(token=claim,name=username)=>q("select public.ks_commit_live_paid_setup('"+aid+"','"+token+"','"+name+"') as result");
const oldTables=['ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots'];
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
create table public.profiles(id uuid primary key,email text,full_name text,subscription_tier text default 'basic',subscription_status text default 'inactive',active_connections integer default 0,connections_allowed integer default 1,subscription_expires_at timestamptz,stripe_checkout_session_id text,stripe_payment_intent_id text);
create table public.iptv_customers(id uuid primary key default gen_random_uuid(),external_id bigint unique,username text,customer_name text,email text,package_name text,trial boolean,connections_allowed integer,expiration_at timestamptz,renewal_at timestamptz,monthly_price numeric,payment_status text,last_payment_at timestamptz,account_status text,source text,iptv_password text,phone text);
create table public.iptv_payments(id uuid primary key default gen_random_uuid(),customer_id uuid references public.iptv_customers(id),amount numeric,payment_method text,payment_status text,paid_at timestamptz,period_start timestamptz,period_end timestamptz,reference text,notes text);
create table public.iptv_customer_activity(customer_id uuid references public.iptv_customers(id),activity_type text,title text,details text);
create table public.ks_crm_portal_links(customer_id uuid primary key references public.iptv_customers(id),user_id uuid,email_at_link text,confirmed_at_link timestamptz,external_id bigint,linked_by uuid);
create table public.ks_payment_receipts(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections integer,duration_days integer,amount_cents integer,currency text,activated boolean not null default false,expires_at timestamptz,recorded_at timestamptz not null default now());
create table public.ks_setup_order_queue(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections integer,duration_days integer,amount_cents integer,currency text,fulfillment_status text,queued_at timestamptz not null default now());
create table public.ks_paid_renewal_completions(operation_id uuid,customer_id uuid,checkout_session_id text,user_id uuid,new_expiry timestamptz,connections integer,package_name text);
create table public.ks_paid_renewal_send_operations(operation_id uuid,state text,result_expiry timestamptz);
create table public.ks_paid_renewal_provider_proofs(operation_id uuid,result_expiry timestamptz);
create table public.ks_setup_review_completions(attempt_id uuid,checkout_session_id text,user_id uuid);
create table public.ks_preview_provisioning_attempts(attempt_id uuid,state text);
create table public.ks_preview_paid_fulfillments(user_id uuid);
create table public.ks_roomba_trial_attempts(admin_id uuid);
create table public.ks_setup_purchase_intents(checkout_session_id text primary key,user_id uuid not null,kind text not null,new_service_attested boolean not null,source text not null,captured_at timestamptz default now());
create table public.ks_preview_streaming_logins(attempt_id uuid,user_id uuid,checkout_session_id text);
insert into auth.users values('${uid}','fixture@example.invalid',now(),false,null),('${admin}','admin@example.invalid',now(),false,null);
insert into public.profiles(id,email,full_name) values('${uid}','fixture@example.invalid','Fixture');
`);
for(const t of oldTables)await db.exec('create table public.'+t+'(reseller_id text primary key)');
await db.exec(await readFile(new URL('../../supabase/migrations/20261025033932_add_private_live_checkout_intent_binding.sql',import.meta.url),'utf8'));
 await db.exec('alter table public.ks_live_checkout_requests add column renewal_customer_id uuid,add column renewal_external_id bigint;create role ks_saved_order_worker;create role ks_live_order_worker;create role authenticator');
await db.exec(await read('ks-restored-function-definitions.sql'));
await db.exec("create trigger receipt_guard before update on public.ks_payment_receipts for each row execute function public.ks_guard_receipt_only_activation();create trigger crm_guard before insert or update on public.iptv_customers for each row execute function public.ks_guard_preview_paid_customer();create trigger queue_guard before insert or update or delete on public.ks_setup_order_queue for each row execute function public.ks_guard_setup_order_queue()");
for(const t of oldTables)await db.exec('create trigger old_exclusion before insert on public.'+t+' for each row execute function public.ks_guard_reseller_reservation_exclusion()');

try{
 for(const name of ['ks-live-checkout-gateway-candidate.sql','ks-single-customer-pilot-candidate.sql','ks-live-storage-candidate.sql','ks-live-completion-candidate.sql','ks-live-credential-candidate.sql','ks-live-billing-candidate.sql','ks-live-confirmation-candidate.sql','ks-live-store-rpc-candidate.sql','ks-live-verified-confirmation-candidate.sql','ks-live-payment-status-candidate.sql','ks-verified-live-credential-candidate.sql'])await db.exec(await read(name));
 await db.exec("create schema ks_live_execution_gateway; create table ks_live_execution_gateway.execution_control(singleton boolean primary key,enabled boolean not null,operator_id uuid); insert into ks_live_execution_gateway.execution_control values(true,false,'"+admin+"');");
 // Verify the actual locked installation package in this disposable database
 // before installing the intentionally enabled test fixtures.
 const installation=await read('ks-auto-locked-install-candidate.sql');
 await db.exec(installation);
 const installed=(await q("select (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_auto_execution_gateway') as functions,(select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_auto_execution_gateway' and c.relkind='r' and c.relrowsecurity) as protected_tables,(select rolcanlogin from pg_roles where rolname='ks_auto_order_worker') as can_login,has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','USAGE') as can_use"))[0];
 assert.deepEqual(installed,{functions:3,protected_tables:4,can_login:false,can_use:false});
 await assert.rejects(()=>db.workerQuery('select ks_auto_execution_gateway.claim_next() as v'));
 await assert.rejects(()=>db.exec(installation));
 // A rejected explicit BEGIN migration must be rolled back on the same native session.
 await db.exec('rollback');
 assert.equal((await q("select enabled from ks_auto_execution_gateway.control"))[0].enabled,false);
 console.log('PASS locked installation package: private schema, 4 RLS tables, 3 inaccessible functions, NOLOGIN and duplicate install denied');
 // Disposable rehearsal only: remove newly installed locked objects to run
 // previously verified active fixtures. Never run this cleanup in production.
 await db.exec('drop schema ks_auto_execution_gateway cascade; drop role ks_auto_order_worker;');
 for(const file of ['ks-auto-execution-gateway-candidate.sql','ks-auto-dispatch-candidate.sql','ks-auto-claim-store-candidate.sql'])await db.exec(await readFile(new URL('./fixtures/'+file,import.meta.url),'utf8'));
 await db.exec(await read('ks-auto-runtime-extension-candidate.sql'));
 // Use the exact catalog migration and integrated gateway in the disposable database.
 await db.exec(await read('ks-multi-package-catalog-candidate.sql'));
 await db.exec(await read('ks-existing-worker-catalog-integration.sql'));
 await db.exec(await read('ks-existing-checkout-catalog-integration.sql'));
 await db.exec("alter role ks_auto_order_worker login valid until 'infinity'");
 await db.exec('grant usage on schema ks_auto_execution_gateway to ks_auto_order_worker; grant execute on function ks_auto_execution_gateway.claim_next(),ks_auto_execution_gateway.read_package_policy(uuid,text),ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz),ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb),ks_auto_execution_gateway.notify_claim(uuid,text,jsonb) to ks_auto_order_worker');
 const {rows:[identity]}=await db.query("select to_jsonb(u) as v from auth.users u where id=$1",[uid]);const customer=identity.v;
 const {rows:[opIdentity]}=await db.query("select to_jsonb(u) as v from auth.users u where id=$1",[admin]);const operator=opIdentity.v;
 const env={VERCEL_ENV:'production',KS_LIVE_PAYMENTS_ENABLED:'false',KS_CHECKOUT_INTENT_ENABLED:'true',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_CHECKOUT_ROUTE_ENABLED:'true',KS_LIVE_PAYMENT_STATUS_ENABLED:'true',KS_LIVE_CREDENTIAL_ENABLED:'true',KS_LIVE_WORKER_ENABLED:'true',KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_LIVE_EMAIL_ENABLED:'true',KS_LIVE_OPERATOR_ID:admin,KS_LIVE_LOGIN_KEY_ID:'fixture-live',KS_LIVE_LOGIN_ENCRYPTION_KEY:Buffer.alloc(32,8).toString('base64'),KS_LIVE_APPROVAL_KEY:Buffer.alloc(32,7).toString('base64')};
 const tables=new Set(['ks_live_checkout_requests','ks_setup_purchase_intents','ks_payment_receipts','ks_setup_order_queue','profiles']);
 const funcs=new Set(['ks_reserve_verified_new_checkout','ks_bind_verified_new_checkout','ks_reserve_catalog_checkout','ks_bind_catalog_checkout','ks_record_paid_checkout','ks_paid_order_route_candidate','ks_assert_preview_new_customer','ks_read_verified_live_payment_status','ks_reserve_live_provisioning','ks_load_live_provisioning','ks_begin_live_provisioning','ks_verify_live_provisioning','ks_uncertain_live_provisioning','ks_commit_live_paid_setup','ks_find_live_login_reference','ks_read_verified_live_login','ks_prepare_verified_live_confirmation','ks_finish_live_confirmation']);
 const rpc=async(name,args)=>{
  assert(funcs.has(name));const a={...args};if(name==='ks_commit_live_paid_setup')delete a.p_owner;
  const vals=Object.values(a).map(v=>v&&typeof v==='object'&&!Array.isArray(v)?JSON.stringify(v):v);
  const fields=Object.keys(a).map((k,i)=>{assert(/^p_[a-z_]+$/.test(k));return k+' => $'+(i+1)+(k==='p_bouquets'?'::integer[]':k==='p_envelope'?'::jsonb':'');});
  try{return {data:(await db.query('select public.'+name+'('+fields.join(',')+') as v',vals)).rows[0].v};}catch(e){console.error('isolated RPC failed: '+name+' '+e.message);return {error:true};}
 };
 const auth={auth:{async getUser(t){return {data:{user:t==='customer'?customer:t==='operator'?operator:null}};},admin:{async getUserById(id){return {data:{user:id===uid?customer:null}};}}}};
 const database={...auth,rpc,from(table){assert(tables.has(table));const filters=[];const chain={eq(k,v){assert(/^[a-z_]+$/.test(k));filters.push([k,v]);return chain;},async maybeSingle(){const rows=(await db.query('select to_jsonb(t) as v from public.'+table+' t where '+filters.map(([k],i)=>k+'=$'+(i+1)).join(' and '),filters.map(x=>x[1]))).rows;return {data:rows[0]?.v??null};}};return {select(){return chain;}};}};
 const realStripe=new Stripe('sk_test_fixture_only');let session,creates=0,providerCreates=0,emails=0,balance=50,providerLine,generatedLogin;
 const stripe={webhooks:realStripe.webhooks,checkout:{sessions:{async create(params,opts){creates++;assert(opts.idempotencyKey.startsWith('ks_checkout_live_v1_'));session={id:sid,livemode:true,mode:'payment',status:'open',payment_status:'unpaid',currency:'usd',amount_total:params.line_items[0].price_data.unit_amount,amount_subtotal:params.line_items[0].price_data.unit_amount,metadata:params.metadata,client_reference_id:params.client_reference_id,customer_email:params.customer_email,expires_at:params.expires_at,url:'https://checkout.stripe.com/c/pay/'+sid};return {id:sid};},async retrieve(id){assert.equal(id,sid);return structuredClone(session);}}}};
 const payments={retrieve:(...a)=>stripe.checkout.sessions.retrieve(...a)};
 const packages=[1,3,6,12].flatMap((months,i)=>Array.from({length:5},(_,j)=>({id:String(1000+i*5+j),name:months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:months,unit:'months',credits:(i+1)*(j+1)},trial:null,bouquets:[13,14],issues:[]})));
 const provider={async snapshot(){return {checkedAt:Date.now(),account:{id:'123',credits:balance},packages};},async account(){return {id:'123',credits:balance};},async create(review,login){providerCreates++;generatedLogin=login;balance-=Number(review.creditCostUnits)/1000000;providerLine={id:'987',username:login.username,passwordVerified:true,resellerId:review.resellerId,packageId:review.packageId,connections:review.connections,trial:false,enabled:true,adminEnabled:true,bouquetIds:review.bouquetIds,expiresAt:new Date(Date.now()+30*review.packageMonths*86400000).toISOString()};return providerLine;},async line(id,login){assert.equal(id,providerLine.id);assert.deepEqual(login,generatedLogin);return providerLine;}};
 const req=(body,token='customer',method='POST')=>({method,headers:{authorization:'Bearer '+token,origin:'https://www.kristalstream.com','content-type':'application/json'},body,query:body});
 const invoke=async(handler,r)=>{const res={setHeader(){},status(s){this.code=s;return this;},json(v){this.value=v;}};await handler(r,res);return res;};
 Object.assign(env,{KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_PILOT_RELEASE_MODE:'automatic',KS_LIVE_OPERATOR_ROUTE_ENABLED:'false',KS_AUTO_WORKER_DB_PASSWORD:'a'.repeat(96),KS_LIVE_WORKER_DB_CA_B64:Buffer.from('-----BEGIN CERTIFICATE----- fixture').toString('base64')});
 const checkout=createVerifiedCheckoutRoute({env,auth,admin:database,stripe,providerFactory:()=>provider}),status=createLivePaymentStatus({env,auth,admin:database,stripe}),credential=createVerifiedLiveCredentialReader({env,auth,admin:database,stripe});
 const order={plan:tier,connections,interval:selected.interval,price:selected.cents/100,purchaseKind:'new_service',checkoutRequestId:'55555555-5555-4555-8555-555555555555'};
 let n=0;async function check(name,fn){await fn();n++;console.log('PASS '+name);}
 await check('isolated checkout stays locked until explicitly enabled',async()=>{assert.equal((await invoke(checkout,req(order))).code,503);assert.equal(creates,0);});
 const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date().toISOString(),packages});
 const fixturePackage=mapping.entries.find(p=>p.tier===tier&&p.connections===connections).provider;
 const fixtureCost=fixturePackage.credits*1000000;
 await db.exec("update ks_auto_execution_gateway.verified_package_catalog set package_id='"+fixturePackage.id+"',fingerprint='"+fixturePackage.fingerprint+"',cost_units="+fixtureCost+" where tier='"+tier+"' and connections="+connections);
 await db.exec("insert into ks_auto_execution_gateway.dispatch_policy(reseller_id,enabled,sponsor_id,revision,valid_until,package_id,package_fingerprint,max_order_units,max_daily_units,min_reserve_units,max_daily_orders) values('123',true,'"+admin+"','"+revision+"',now()+interval '3 hours','"+fixturePackage.id+"','"+fixturePackage.fingerprint+"',"+fixtureCost+","+fixtureCost+",2000000,1); update ks_auto_execution_gateway.control set enabled=true,enabled_until=now()+interval '3 hours'; update public.ks_live_checkout_control set enabled=true,catalog_checkout_enabled=true;");
 await check('unapproved package cannot create Stripe session',async()=>{assert.equal((await invoke(checkout,req(order))).code,503);assert.equal(creates,0);});
 await db.exec("insert into ks_auto_execution_gateway.package_approval(reseller_id,policy_revision,package_id,fingerprint,cost_units,enabled) values('123','"+revision+"','"+fixturePackage.id+"','"+fixturePackage.fingerprint+"',"+fixtureCost+",true);");
 await check('authenticated checkout creates and binds one synthetic Stripe session',async()=>{const x=await invoke(checkout,req(order));assert.equal(x.code,200);assert.equal(x.value.reference,sid);const y=await invoke(checkout,req({...order,checkoutReference:sid}));assert.equal(y.code,200);assert.equal(creates,1);assert.equal((await q('select count(*)::int as n from public.ks_live_checkout_requests'))[0].n,1);});
 await check('unpaid return cannot claim successful payment',async()=>{assert.deepEqual((await invoke(status,req({sessionId:sid}))).value,{reference:sid,state:'payment_unconfirmed'});assert.equal(providerCreates,0);});
 session.status='complete';session.payment_status='paid';session.payment_intent={id:'pi_CompletionFixture',status:'succeeded',livemode:true,currency:'usd',amount:selected.cents,amount_received:selected.cents,latest_charge:{id:'ch_CompletionFixture',livemode:true,payment_intent:'pi_CompletionFixture',amount:selected.cents,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}};
 const secret='whsec_fixture_only',raw=JSON.stringify({id:'evt_Rehearsal',livemode:true,type:'checkout.session.completed',data:{object:{id:sid,object:'checkout.session',livemode:true}}});
 const webhook=createReleaseCore({enabled:true,stripe,admin:database,signingSecret:secret}),signature=realStripe.webhooks.generateTestHeaderString({payload:raw,secret});
 const deliver=()=>webhook({method:'POST',rawBody:Buffer.from(raw),signature});
 await check('settled payment is pending receipt before webhook',async()=>{assert.deepEqual((await invoke(status,req({sessionId:sid}))).value,{reference:sid,state:'receipt_pending'});});
 await check('signed webhook records one receipt and queue even on replay',async()=>{assert.equal((await deliver()).body.code,'receipt_recorded');assert.equal((await deliver()).body.code,'receipt_recorded');assert.equal((await q('select count(*)::int as n from public.ks_payment_receipts'))[0].n,1);assert.equal((await q('select count(*)::int as n from public.ks_setup_order_queue'))[0].n,1);assert.equal(providerCreates,0);});
 await check('paid order status is pending setup and login inaccessible',async()=>{assert.deepEqual((await invoke(status,req({sessionId:sid}))).value,{reference:sid,state:'awaiting_activation'});assert.equal((await invoke(credential,req({sessionId:sid}))).code,404);});
 const review=createLiveProvisioningReview({admin:database,payments,provider});
 let orderClaim,readyReview;
 const workerQuery=async(s,args=[])=>{const {rows}=await db.workerQuery(s,args);return rows[0]?.v;};
 const gate=async(operation,args={})=>workerQuery('select ks_auto_execution_gateway.invoke_claim($1::uuid,$2,$3::jsonb) as v',[orderClaim.claimId,operation,JSON.stringify(args)]);
 const send=async({payload,idempotencyKey})=>{emails++;assert.equal(idempotencyKey,'ks-live-confirmation/v1/'+sid);assert.deepEqual(payload.to,[customer.email]);assert(!payload.text.includes(generatedLogin.password));return {id:'fixture_email_id'};};
 const sender=createProductionConfirmationSender({env,admin:database,payments,send});
 env.KS_LIVE_PILOT_RELEASE_MODE='locked';
 const tick=createProductionAutomaticRuntime({env,dependencies:()=>({admin:database,stripe}),providerFactory:()=>provider,sendFactory:()=>send,
  connect:async options=>{
   assert.equal(options.user,'ks_auto_order_worker.jvmaliylbifeboxavrox');assert.equal(options.ssl.rejectUnauthorized,true);
   return {connection:{stream:{encrypted:true,authorized:true}},async query(s,args){const result=await db.workerQuery(s,args);if(s.includes('.claim_next()')&&result.rows[0]?.v?.state==='claimed_no_dispatch')orderClaim=result.rows[0].v;return result;},async end(){}};
  }});
 await check('production automatic runtime locked before claim by default',async()=>{assert.equal((await tick()).state,'locked');assert.equal(providerCreates,0);});
 env.KS_LIVE_PILOT_RELEASE_MODE='automatic';
 await db.exec('update ks_auto_execution_gateway.control set enabled=false');
 await check('unattended gateway initially locked with paid queue present',async()=>{assert.equal((await tick()).state,'locked');assert.equal(providerCreates,0);});
 await check('standing policy enables only reviewed fixture package',async()=>{
   readyReview=await review({sessionId:sid,ownerId:uid});
   assert.equal(readyReview.packageId,fixturePackage.id);assert.equal(readyReview.packageFingerprint,fixturePackage.fingerprint);assert.equal(readyReview.creditCostUnits,String(fixtureCost));
   await db.exec("update ks_auto_execution_gateway.control set enabled=true,enabled_until=now()+interval '3 hours'");
 });
 await check('verified webhook triggers production automatic runtime and replay cannot recreate or resend',async()=>{
   const verified=await deliver();assert.equal(verified.body.code,'receipt_recorded');assert.equal((await wakeAfterVerifiedReceipt({env,result:verified,run:tick})).state,'completed');assert.equal(providerCreates,1);assert.equal(balance,50-fixturePackage.credits);assert.equal(emails,1);
   assert.equal((await wakeAfterVerifiedReceipt({env,result:await deliver(),run:tick})).state,'no_order');assert.equal(providerCreates,1);assert.equal(emails,1);
   const counts=(await q("select (select count(*)::int from public.iptv_customers) as crm,(select count(*)::int from public.iptv_payments) as payments,(select count(*)::int from public.ks_live_streaming_logins) as logins,(select count(*)::int from public.ks_live_confirmation_outbox) as emails,(select count(*)::int from public.ks_live_reseller_dispatches) as locks,(select count(*)::int from ks_auto_execution_gateway.dispatch_ledger) as automatic"))[0];
   assert.deepEqual(counts,{crm:1,payments:1,logins:1,emails:1,locks:0,automatic:1});assert.equal(await gate('check_dispatch'),false);
 });
 await check('verified status and explicit owner credential reveal agree',async()=>{assert.deepEqual((await invoke(status,req({sessionId:sid}))).value,{reference:sid,state:'setup_complete'});const d=await invoke(credential,req({},'customer','GET'));assert.deepEqual(d.value,{accountId:uid,reference:sid});const a=await invoke(credential,req({sessionId:sid},'customer','GET'));assert.equal(a.value.ready,true);assert(!Object.hasOwn(a.value,'login'));const v=await invoke(credential,req({sessionId:sid}));assert.equal(v.code,200);assert.deepEqual(v.value.login,generatedLogin);assert.equal((await invoke(credential,req({sessionId:sid},'operator'))).code,404);});

 await check('notification sends one synthetic confirmation and replay does not resend',async()=>{assert.equal((await sender(sid)).status,'sent');assert.equal((await sender(sid)).status,'sent');assert.equal(emails,1);assert.equal(providerCreates,1);});
 await check('refund blocks status and credential reveal after fulfillment',async()=>{session.payment_intent.latest_charge.refunded=true;assert.equal((await invoke(status,req({sessionId:sid}))).code,503);assert.equal((await invoke(credential,req({sessionId:sid}))).code,503);assert.equal(providerCreates,1);assert.equal(emails,1);});
 await db.exec('update public.ks_live_checkout_control set enabled=false; update ks_auto_execution_gateway.control set enabled=false;');
 await check('relock denies checkout and worker operations',async()=>{env.KS_LIVE_WORKER_ENABLED='false';assert.equal((await invoke(checkout,req(order))).code,503);assert.equal((await workerQuery('select ks_auto_execution_gateway.claim_next() as v')).state,'locked');assert.equal((await tick()).state,'locked');assert.equal(providerCreates,1);});
 console.log('PASS '+n+' complete automatic purchase rehearsal checks for '+tier+' / '+connections+' connections; actual candidate modules and native local database; simulated Stripe and XUI and email only');
}finally{/* Disposable database lifetime is managed by runner. */}
}
