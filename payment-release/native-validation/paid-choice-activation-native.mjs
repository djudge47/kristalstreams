import assert from 'node:assert/strict';
import Stripe from 'stripe';
import {isolatedPostgres} from './native-db.mjs';
import {prepare} from './public-rehearsal-setup.mjs';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
import {createPaidChoiceCheckoutRouteRehearsal} from '../_server/ks-paid-choice-checkout-route-rehearsal.js';
import {createVerifiedCheckoutRoute} from '../_server/ks-verified-checkout-route.js';
import {createPaidChoiceAutomaticScheduledRehearsal} from '../_server/ks-auto-scheduled-candidate.js';
import {createPaidChoiceClaimScopeRehearsal} from '../_server/ks-paid-choice-claim-scope-rehearsal.js';
import {openPaidChoiceAttemptLogin} from '../_server/ks-paid-choice-activation-reservation-rehearsal.js';
import {liveReviewDigest} from '../_server/ks-live-worker-contract.js';
import {createLiveProvisioningReview} from '../_server/ks-live-provisioning-review.js';
import {randomUUID,createHash} from 'node:crypto';
import {generateStreamingLogin,sealStreamingLogin} from '../_server/ks-live-login-envelope.js';
import {createReleaseCore,wakeAfterVerifiedReceipt} from '../_server/ks-production-webhook.js';
import {createRuntimeHandler} from '../_server/ks-production-runtime.js';
import {createProductionAutomaticRuntime} from '../_server/ks-auto-production-runtime.js';

import {createLivePaymentStatus} from '../_server/ks-live-payment-status.js';
import {createVerifiedLiveCredentialReader,createVerifiedPaidChoiceCredentialReaderRehearsal} from '../_server/ks-verified-live-credential.js';
import {readFile} from 'node:fs/promises';
import {assemblePaidChoiceLockedRelease,assemblePaidChoiceActivation,assemblePaidChoiceActivationRollback} from './assemble-paid-choice-locked-release.mjs';
const uid='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222',revision='33333333-3333-4333-8333-333333333333',sid='cs_live_PublicFixture',rid='55555555-5555-4555-8555-555555555555',pi='pi_PublicFixture';
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>Array.from({length:5},(_,j)=>({id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14,15,16],issues:[]})));
const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date().toISOString(),packages});
async function rehearse(tier,connections,mode,fault=false,production=false){
 const p=retailPlans[tier],amount=p.prices[connections-1],cost=costs[tier][connections-1],native=await isolatedPostgres({tls:true});
 const db={query:(...args)=>native.admin.query(...args),exec:s=>native.admin.query(s)};
 try{
  const {q}=await prepare({db,uid,admin,revision,packages,mapping});
  await db.exec("create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;set ks.paid_choice_disposable_ack='synthetic-paid-choice-native-v1'");
  const fixtureBouquets={'USA Channels':13,'Movies English':14,'Series English':15};
  let releaseOptions;
  if(production){
   await db.exec('create role ks_paid_activation_controller superuser login');
   const controller=await native.connect('ks_paid_activation_controller',true);
   await controller.query('alter role postgres nosuperuser createrole bypassrls');
   releaseOptions={fixtureGuardHash:(await q("select encode(sha256(convert_to(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),'UTF8')),'hex') as hash"))[0].hash,bouquets:fixtureBouquets};
   await db.exec(await assemblePaidChoiceLockedRelease(releaseOptions));
   await db.exec(await assemblePaidChoiceActivation(releaseOptions));
   // Real reversible activation before admission; then re-activate for the
   // production composition. Neither fixture operation enables controls.
   await db.exec(await assemblePaidChoiceActivationRollback(releaseOptions));
   await db.exec(await assemblePaidChoiceActivation(releaseOptions));
  }else for(const name of ['ks-paid-choice-native-candidate.sql','ks-paid-choice-activation-native-candidate.sql'])await db.exec(await readFile(new URL('../sql/'+name,import.meta.url),'utf8'));
  const old=(await q("insert into public.iptv_customers(external_id,username,customer_name,email,account_status,source,iptv_password) values(456,'LegacyFixture','Legacy Fixture','legacy@example.invalid','active','imported','synthetic-legacy-only') returning to_jsonb(iptv_customers) as v"))[0].v;
  const chosen=mode==='custom'?{mode,displayName:'Fixture User',username:'FixtureUser8',password:'FixturePass123'}:{mode,displayName:'Fixture User'};
  const legacyPreserved=async()=>assert.deepEqual((await q('select to_jsonb(c) as v from public.iptv_customers c where external_id=456'))[0].v,old);
  const customer=(await q("select to_jsonb(u) as v from auth.users u where id=$1",[uid]))[0].v;
  const operator=(await q("select to_jsonb(u) as v from auth.users u where id=$1",[admin]))[0].v;
  const svc=await native.connect('authenticator');await svc.query('set role service_role');
  const funcs=new Set(['ks_public_checkout_recovery_candidates','ks_release_expired_public_checkout','ks_reserve_public_new_checkout','ks_bind_public_new_checkout','ks_record_paid_checkout','ks_paid_order_route_candidate','ks_assert_preview_new_customer','ks_read_verified_live_payment_status','ks_find_live_login_reference','ks_read_verified_live_login','ks_reserve_public_new_checkout_with_choice','ks_bind_public_new_checkout_with_choice','ks_read_verified_paid_choice_login']);
  const tables=new Set(['ks_live_checkout_requests','ks_setup_purchase_intents','ks_payment_receipts','ks_setup_order_queue','profiles']);
  const rpc=async(name,args)=>{
    assert(funcs.has(name),'unapproved service RPC '+name);
    const vals=Object.values(args).map(v=>v&&typeof v==='object'&&!Array.isArray(v)?JSON.stringify(v):v);
    const fields=Object.keys(args).map((k,i)=>{assert(/^p_[a-z_]+$/.test(k));return k+' => $'+(i+1);});
    try{return {data:(await svc.query('select public.'+name+'('+fields.join(',')+') as v',vals)).rows[0].v};}catch(e){console.log('fixture RPC rejected:',name,e.message);return {error:true};}
  };
  const auth={auth:{async getUser(t){return {data:{user:t==='customer'?customer:t==='operator'?operator:null}};},admin:{async getUserById(id){return {data:{user:id===uid?customer:null}};}}}};
  const database={...auth,rpc,from(table){assert(tables.has(table));const filters=[];const chain={eq(k,v){assert(/^[a-z_]+$/.test(k));filters.push([k,v]);return chain;},async maybeSingle(){try{const rows=(await svc.query('select to_jsonb(t) as v from public.'+table+' t where '+filters.map(([k],i)=>k+'=$'+(i+1)).join(' and '),filters.map(x=>x[1]))).rows;return {data:rows[0]?.v??null};}catch(e){console.log('fixture table rejected:',table,e.message);return {error:true};}}};return {select(){return chain;}};}};
  const env={KS_PAID_CHOICE_REHEARSAL:'fixture-only',VERCEL_ENV:'production',KS_LIVE_PILOT_RELEASE_MODE:'automatic',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',
    KS_CHECKOUT_INTENT_ENABLED:'true',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_CHECKOUT_ROUTE_ENABLED:'true',KS_LIVE_CUSTOMER_ADMISSION_ENABLED:'true',
    KS_LIVE_PAYMENT_STATUS_ENABLED:'true',KS_LIVE_CREDENTIAL_ENABLED:'true',KS_LIVE_WORKER_ENABLED:'true',KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_LIVE_EMAIL_ENABLED:'true',KS_LIVE_OPERATOR_ROUTE_ENABLED:'false',
    KS_PUBLIC_CATALOG_POLICY_ENABLED:'true',KS_PUBLIC_CHECKOUT_ENABLED:'true',KS_PUBLIC_CATALOG_DAILY_UNITS:'47000000',VITE_KS_PUBLIC_CATALOG_UI:'1',VITE_KS_LIVE_PILOT_UI:'0',
    KS_LIVE_OPERATOR_ID:admin,KS_LIVE_LOGIN_KEY_ID:'fixture-live',KS_LIVE_LOGIN_ENCRYPTION_KEY:Buffer.alloc(32,8).toString('base64'),KS_LIVE_APPROVAL_KEY:Buffer.alloc(32,7).toString('base64'),KS_AUTO_WORKER_DB_PASSWORD:'a'.repeat(96),KS_LIVE_WORKER_DB_PASSWORD:'b'.repeat(96),KS_LIVE_WORKER_DB_CA_B64:Buffer.from(native.ca).toString('base64')};
  if(production){delete env.KS_PAID_CHOICE_REHEARSAL;Object.assign(env,{KS_PAID_CHOICE_ENABLED:mode==='legacy'?'false':'true',KS_PAID_CHOICE_CHECKOUT_ENABLED:mode==='legacy'?'false':'true',KS_PAID_CHOICE_PROVIDER_VERIFIED:'true',KS_PAID_CHOICE_APPROVED_BOUQUETS:JSON.stringify({'USA Channels':13,'Movies English':14,'Series English':15})});}
  // Synthetic SDK only for signature generation/verification. No request is ever sent.
  const realStripe=new Stripe('sk_test_fixture_only');let session,creates=0,providerCreates=0,emails=0,balance=cost+2,providerLine,generatedLogin;
  const stripe={webhooks:realStripe.webhooks,checkout:{sessions:{async create(params,opts){creates++;assert(opts.idempotencyKey.startsWith('ks_checkout_live_v1_'));session={id:sid,object:'checkout.session',livemode:true,mode:'payment',status:'open',payment_status:'unpaid',payment_intent:null,subscription:null,after_expiration:null,recovered_from:null,payment_link:null,invoice:null,currency:'usd',amount_total:params.line_items[0].price_data.unit_amount,amount_subtotal:params.line_items[0].price_data.unit_amount,metadata:params.metadata,client_reference_id:params.client_reference_id,customer_email:params.customer_email,expires_at:params.expires_at,url:'https://checkout.stripe.com/c/pay/'+sid};return {id:sid};},async retrieve(id){assert.equal(id,sid);return structuredClone(session);}}}};
  const provider={async snapshot(){return {checkedAt:Date.now(),account:{id:'123',credits:balance},packages};},async account(){return {id:'123',credits:balance};},async create(review,login,credentialMode){providerCreates++;if(production){assert.deepEqual(review.bouquetIds,mode==='legacy'?[13,14,15,16]:[13,14,15]);if(mode!=='legacy')assert.equal(credentialMode,mode);}if(fault)throw Error('simulated duplicate username');assert.equal(review.creditCostUnits,String(cost*1000000));assert.equal(review.connections,connections);assert.equal(review.packageMonths,p.months);generatedLogin=login;balance-=Number(review.creditCostUnits)/1000000;assert.equal(balance,2);providerLine={id:'987',username:login.username,passwordVerified:true,resellerId:review.resellerId,packageId:review.packageId,connections:review.connections,trial:false,enabled:true,adminEnabled:true,bouquetIds:review.bouquetIds,expiresAt:new Date(Date.now()+p.months*30*86400000).toISOString()};return providerLine;},async line(id,login){assert.equal(id,providerLine.id);assert.deepEqual(login,generatedLogin);return providerLine;}};
  const req=(body,token='customer',method='POST')=>({method,headers:{authorization:'Bearer '+token,origin:'https://www.kristalstream.com','content-type':'application/json',...(production&&mode!=='legacy'?{'x-ks-paid-choice':'1'}:{})},body,query:body});
  const invoke=async(handler,r)=>{const res={setHeader(){},status(s){this.code=s;return this;},json(v){this.value=v;}};await handler(r,res);return res;};
  const connect=async opts=>{assert.equal(opts.user,'ks_auto_order_worker.jvmaliylbifeboxavrox');const c=await native.connect('ks_auto_order_worker',true);assert(c.connection.stream.encrypted&&c.connection.stream.authorized);return c;};
  const runtimeOptions={env,dependencies:()=>({auth,admin:database,stripe}),connect,publicProviderFactory:async()=>provider};
  const checkout=production?createRuntimeHandler('checkout',runtimeOptions):mode==='legacy'?createVerifiedCheckoutRoute({env,auth,admin:database,stripe,publicProviderFactory:async()=>provider}):createPaidChoiceCheckoutRouteRehearsal({env,auth,admin:database,stripe,providerFactory:async()=>provider});
  const status=createLivePaymentStatus({env,auth,admin:database,stripe}),credential=production?createRuntimeHandler('credential',runtimeOptions):createVerifiedPaidChoiceCredentialReaderRehearsal({env,auth,admin:database,stripe}),legacyReader=createVerifiedLiveCredentialReader({env,auth,admin:database,stripe});
  const order={plan:tier,connections,interval:p.interval,price:amount/100,purchaseKind:'new_service',checkoutRequestId:rid,...(mode==='legacy'?{}:{credentialChoice:chosen})};
  let result=await invoke(checkout,req(order));assert.ok([409,503].includes(result.code));assert.equal(creates,0);
  await db.exec("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()+interval '4 hours';update ks_auto_execution_gateway.dispatch_policy set scope='public_catalog_v1',enabled=true,public_checkout_enabled=true,max_order_units=47000000,max_daily_units=47000000,min_reserve_units=2000000,max_daily_orders=3");
  if(production&&mode!=='legacy'){
   env.KS_PAID_CHOICE_CHECKOUT_ENABLED='false';assert.equal((await invoke(checkout,req(order))).code,503);assert.equal(creates,0);env.KS_PAID_CHOICE_CHECKOUT_ENABLED='true';
   const map=env.KS_PAID_CHOICE_APPROVED_BOUQUETS;env.KS_PAID_CHOICE_APPROVED_BOUQUETS='{}';assert.equal((await invoke(checkout,req(order))).code,503);assert.equal(creates,0);env.KS_PAID_CHOICE_APPROVED_BOUQUETS=map;
   // Same ID set but another name assignment must also fail.
   env.KS_PAID_CHOICE_APPROVED_BOUQUETS=JSON.stringify({'USA Channels':14,'Movies English':13,'Series English':15});
   assert.equal((await invoke(checkout,req(order))).code,503);assert.equal(creates,0);
   env.KS_PAID_CHOICE_APPROVED_BOUQUETS=map;
   await db.exec('revoke execute on function ks_paid_choice_private.activation_version_for_claim(uuid) from ks_auto_order_worker');
   assert.equal((await invoke(checkout,req(order))).code,503);assert.equal(creates,0);
   await db.exec('grant execute on function ks_paid_choice_private.activation_version_for_claim(uuid) to ks_auto_order_worker');
   const unmarked=req(order);delete unmarked.headers['x-ks-paid-choice'];assert.equal((await invoke(checkout,unmarked)).code,503);assert.equal(creates,0);
   const malformed=req(order);malformed.headers['x-ks-paid-choice']='0';assert.equal((await invoke(checkout,malformed)).code,503);assert.equal(creates,0);
  }
  result=await invoke(checkout,req(order));assert.equal(result.code,200,JSON.stringify(result));assert.equal(result.value.reference,sid);assert.equal(session.amount_total,amount);
  result=await invoke(checkout,req({...order,checkoutReference:sid}));assert.equal(result.code,200);assert.equal(creates,1);
  assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'payment_unconfirmed');assert.equal(providerCreates,0);
  session.status='complete';session.payment_status='paid';session.payment_intent={id:pi,status:'succeeded',livemode:true,currency:'usd',amount,amount_received:amount,latest_charge:{id:'ch_PublicFixture',livemode:true,payment_intent:pi,amount,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}};
  const secret='whsec_fixture_only',raw=JSON.stringify({id:'evt_PublicFixture',livemode:true,type:'checkout.session.completed',data:{object:{id:sid,object:'checkout.session',livemode:true}}});
  const webhook=createReleaseCore({enabled:true,stripe,admin:database,signingSecret:secret}),signature=realStripe.webhooks.generateTestHeaderString({payload:raw,secret});
  assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'receipt_pending');
  const deliver=()=>webhook({method:'POST',rawBody:Buffer.from(raw),signature});
  const receipt=await deliver();assert.equal(receipt.body.code,'receipt_recorded',JSON.stringify(receipt));assert.equal((await deliver()).body.code,'receipt_recorded');
  assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'awaiting_activation');
  assert.equal((await invoke(credential,req({sessionId:sid}))).code,404);
  if(production){
   // Test the registered runtime compositions, including actual TLS identity
   // and database gateway proof before a claim. Only Stripe/provider/mail
   // transports and the isolated DB connector are synthetic.
   let mail=0;
   const run=createProductionAutomaticRuntime({env,dependencies:()=>({admin:database,stripe}),connect,providerFactory:()=>provider,choiceProviderFactory:()=>provider,sendFactory:()=>async({payload,idempotencyKey})=>{mail++;assert.equal(idempotencyKey,'ks-live-confirmation/v1/'+sid);assert.deepEqual(payload.to,[customer.email]);assert(!payload.text.includes(generatedLogin.password));return {id:'fixture_email_id'};}});
   env.KS_PAID_CHOICE_ENABLED='true'; // mixed compatibility also processes pre-cutover legacy orders
   env.KS_PAID_CHOICE_CHECKOUT_ENABLED='false'; // stop new admission; finish paid orders
   await db.exec('revoke execute on function ks_paid_choice_private.activation_version_for_claim(uuid) from ks_auto_order_worker');
   assert.equal((await run()).state,'configuration_locked');assert.equal((await q('select count(*)::int n from ks_auto_execution_gateway.claims'))[0].n,0);assert.equal(providerCreates,0);
   await db.exec('grant execute on function ks_paid_choice_private.activation_version_for_claim(uuid) to ks_auto_order_worker');
   const committedMap=env.KS_PAID_CHOICE_APPROVED_BOUQUETS;
   env.KS_PAID_CHOICE_APPROVED_BOUQUETS=JSON.stringify({'USA Channels':14,'Movies English':13,'Series English':15});
   assert.equal((await run()).state,'configuration_locked');assert.equal((await q('select count(*)::int n from ks_auto_execution_gateway.claims'))[0].n,0);
   env.KS_PAID_CHOICE_APPROVED_BOUQUETS=committedMap;
   const unmarkedAfter=req(order);delete unmarkedAfter.headers['x-ks-paid-choice'];assert.equal((await invoke(checkout,unmarkedAfter)).code,503);assert.equal(creates,1);
   const outcome=await wakeAfterVerifiedReceipt({env,result:receipt,run});
   assert.equal(outcome.state,fault?'requires_review':'completed',JSON.stringify(outcome));
   assert.equal((await run()).state,'no_order');assert.equal(providerCreates,1);assert.equal(mail,fault?0:1);
   assert.equal((await q('select count(*)::int n from ks_auto_execution_gateway.dispatch_ledger'))[0].n,1);
   await legacyPreserved();
   if(fault){
    assert.equal((await q('select count(*)::int n from public.ks_live_reseller_dispatches'))[0].n,1);
    assert.equal((await q('select count(*)::int n from public.iptv_customers'))[0].n,1);
    assert.equal((await invoke(credential,req({sessionId:sid}))).code,404);
    console.log('PASS production composition duplicate/uncertain outcome: one provider attempt, shared lock held, no CRM insertion, no credential reveal');return;
   }
   assert.equal(balance,2);
   const a=(await q("select login_envelope->>'version' version from public.ks_live_provisioning_attempts"))[0];assert.equal(a.version,mode==='legacy'?'1':'2');
   assert.equal((await q('select count(*)::int n from ks_paid_choice_private.activation_bindings'))[0].n,mode==='legacy'?0:1);
   assert.equal((await q('select count(*)::int n from public.ks_live_reseller_dispatches'))[0].n,0);
   assert.equal((await q('select count(*)::int n from public.iptv_payments'))[0].n,1);
   assert.equal((await q('select count(*)::int n from public.iptv_customers'))[0].n,2);
   const row=(await q('select username,iptv_password from public.iptv_customers where external_id=987'))[0];assert.equal(row.username,generatedLogin.username);assert.equal(row.iptv_password,null);
   if(mode==='custom')assert.deepEqual(generatedLogin,{username:chosen.username,password:chosen.password});
   for(const secret of Object.values(generatedLogin))assert(!JSON.stringify(session.metadata).includes(secret));
   assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'setup_complete');
   const safe=await invoke(credential,req({sessionId:sid},'customer','GET'));assert.equal(safe.value.ready,true);assert(!Object.hasOwn(safe.value,'login'));
   const reveal=await invoke(credential,req({sessionId:sid}));assert.equal(reveal.code,200);assert.deepEqual(reveal.value.login,generatedLogin);
   assert.equal((await invoke(credential,req({sessionId:sid},'operator'))).code,404);
   session.payment_intent.latest_charge.refunded=true;assert.equal((await invoke(credential,req({sessionId:sid}))).code,503);
   console.log('PASS production composition '+mode+': checkout authority, paid receipt wake, durable version routing, exact approved bouquets for v2, CRM and owner dashboard; admission disabled after payment');return;
  }
  const worker=await native.connect('ks_auto_order_worker',true),second=await native.connect('ks_auto_order_worker',true);
  const invokeSql=(client,sql,values=[])=>client.query(sql,values).then(x=>x.rows[0].v);
  const claim=await invokeSql(worker,'select ks_auto_execution_gateway.claim_next() as v');assert.equal(claim.state,'claimed_no_dispatch');
  const gateway=(c,op,args)=>invokeSql(c,'select ks_auto_execution_gateway.invoke_claim($1,$2,$3) as v',[claim.claimId,op,JSON.stringify(args)]);
  const readReview=createLiveProvisioningReview({admin:database,payments:stripe.checkout.sessions,provider});
  let reviewedAt;
  const review=async args=>{const value=await readReview(args);reviewedAt=Date.now();return value;};
  const r=await review({sessionId:sid,ownerId:uid}),approvalKey=Buffer.from(env.KS_LIVE_APPROVAL_KEY,'base64');
  const schedulerEnv={...env,KS_AUTO_EXECUTION_CANDIDATE:'fixture',KS_AUTO_SCHEDULE_CANDIDATE:'fixture'};
  const scope=(client,p=revision)=>createPaidChoiceClaimScopeRehearsal({env:schedulerEnv,claim,policyRevision:p,query:(sql,args)=>invokeSql(client,sql,args),admin:database,stripe,provider,reviewedAt:()=>reviewedAt});
  const first=await scope(worker),otherScope=await scope(second);
  assert.equal(first.credentialVersion,mode==='legacy'?1:2);
  let storedLogin;
  if(mode!=='legacy'){
   const oldAttempt=randomUUID(),oldLogin=generateStreamingLogin(),oldEnvelope=sealStreamingLogin(oldLogin,{environment:'production',ownerId:uid,sessionId:sid,attemptId:oldAttempt},{KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID});
   const bad={p_attempt:oldAttempt,p_owner:uid,p_session:sid,p_intent:pi,p_digest:liveReviewDigest(r),p_reseller:r.resellerId,p_package:r.packageId,p_months:r.packageMonths,p_connections:r.connections,p_cost:r.creditCostUnits,p_bouquets:r.bouquetIds,p_fingerprint:r.packageFingerprint,p_envelope:oldEnvelope,p_username_hash:createHash('sha256').update(oldLogin.username).digest('hex')};
   await assert.rejects(()=>gateway(worker,'reserve',bad),/paid_choice_activation_binding_required/);
   assert.equal((await q('select count(*)::int n from public.ks_live_provisioning_attempts'))[0].n,0);
   const [a,b]=await Promise.all([first.store.reserve(r),otherScope.store.reserve(r)]);
   assert.deepEqual(a,b);
   const stored=await first.store.load(a.attemptId,uid);storedLogin=openPaidChoiceAttemptLogin(stored,env);
   assert.equal(stored.state,'reserved');assert.equal(stored.envelope.version,2);
   if(mode==='custom')assert.deepEqual(storedLogin,{username:chosen.username,password:chosen.password});
   for(const v of Object.values(storedLogin))assert(!JSON.stringify(stored).includes(v));
   assert.equal((await q('select count(*)::int n from ks_paid_choice_private.activation_bindings'))[0].n,1);
   await assert.rejects(()=>second.query('select * from ks_paid_choice_private.activation_bindings'),/permission denied/);
   await assert.rejects(()=>first.store.load(a.attemptId,admin),/automatic_attempt_binding_required/);
   await assert.rejects(()=>gateway(worker,'reserve',bad));
   assert.equal((await invoke(credential,req({sessionId:sid}))).code,404);
  }
  let claimCalls=0,notifications=0;
  const tick=createPaidChoiceAutomaticScheduledRehearsal({env:schedulerEnv,review,payments:stripe.checkout.sessions,approvalKey,
   claimNext:async()=>claimCalls++===0?claim:invokeSql(worker,'select ks_auto_execution_gateway.claim_next() as v'),
   readPolicy:rv=>invokeSql(worker,'select ks_auto_execution_gateway.read_policy($1,$2) as v',[claim.claimId,rv.resellerId]),
   makeScope:({claim:bound,policyRevision})=>{assert.equal(bound.claimId,claim.claimId);return scope(worker,policyRevision);},
   notify:async reference=>{assert.equal(reference,sid);notifications++;return {status:'sent'};}
  });
  const done=await tick();assert.equal(done.state,fault?'requires_review':'completed');
  assert.equal((await tick()).state,'no_order');assert.equal(providerCreates,1);assert.equal(notifications,fault?0:1);
  if(mode==='legacy'){storedLogin=generatedLogin;assert.equal((await q('select count(*)::int n from ks_paid_choice_private.activation_bindings'))[0].n,0);}
  assert.equal((await q("select count(*)::int n from ks_auto_execution_gateway.dispatch_ledger"))[0].n,1);
  await legacyPreserved();
  if(fault){
   assert.equal((await q("select count(*)::int n from public.ks_live_reseller_dispatches"))[0].n,1);
   assert.equal((await q("select count(*)::int n from public.iptv_customers"))[0].n,1);
   assert.equal((await invoke(credential,req({sessionId:sid}))).code,404);
   console.log('PASS native duplicate outcome holds shared reseller lock, no CRM insertion, no retry or credential reveal');return;
  }
  assert.deepEqual(generatedLogin,storedLogin);assert.equal(balance,2);
  const v=(await q("select (select count(*)::int from public.iptv_customers) as crm,(select count(*)::int from public.iptv_payments) as payments,(select count(*)::int from public.ks_live_streaming_logins) as logins,(select count(*)::int from public.ks_live_reseller_dispatches) as locks"))[0];
  assert.deepEqual(v,{crm:2,payments:1,logins:1,locks:0});
  const customerRow=(await q("select username,iptv_password from public.iptv_customers where external_id=987"))[0];assert.equal(customerRow.username,storedLogin.username);assert.equal(customerRow.iptv_password,null);
  assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'setup_complete');
  assert.deepEqual((await invoke(credential,req({},'customer','GET'))).value,{accountId:uid,reference:sid});
  const safe=await invoke(credential,req({sessionId:sid},'customer','GET'));assert.equal(safe.value.ready,true);assert(!Object.hasOwn(safe.value,'login'));
  const revealed=await invoke(credential,req({sessionId:sid}));assert.equal(revealed.code,200);assert.deepEqual(revealed.value.login,storedLogin);
  assert.equal((await invoke(legacyReader,req({sessionId:sid}))).code,mode==='legacy'?200:503);
  assert.equal((await invoke(credential,req({sessionId:sid},'operator'))).code,404);
  session.payment_intent.latest_charge.refunded=true;assert.equal((await invoke(credential,req({sessionId:sid}))).code,503);
  console.log('PASS native '+mode+' paid credential activation with atomic CRM billing and owner-only dashboard reveal; existing CRM unchanged');
 }finally{await native.close();}
}
const production=process.argv.includes('--production-composition');
await rehearse('bronze',1,'custom',false,production);
await rehearse('silver',2,'generated',false,production);
await rehearse('bronze',1,'custom',true,production);
await rehearse('bronze',1,'legacy',false,production);
console.log('PASS 4 native '+(production?'production-composition':'mixed-scheduler')+' credential activation scenarios; synthetic records, Stripe and XUI only.');
