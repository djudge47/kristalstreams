import assert from 'node:assert/strict';
import Stripe from 'stripe';
import {isolatedPostgres} from './native-db.mjs';
import {prepare} from './public-rehearsal-setup.mjs';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
import {createVerifiedCheckoutRoute} from '../_server/ks-verified-checkout-route.js';
import {createReleaseCore,wakeAfterVerifiedReceipt} from '../_server/ks-production-webhook.js';
import {createProductionAutomaticRuntime} from '../_server/ks-auto-production-runtime.js';
import {createLivePaymentStatus} from '../_server/ks-live-payment-status.js';
import {createVerifiedLiveCredentialReader} from '../_server/ks-verified-live-credential.js';
import {readFile} from 'node:fs/promises';
import {lockedReleaseRehearsal} from './paid-choice-locked-release-native.mjs';
const uid='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222',revision='33333333-3333-4333-8333-333333333333',sid='cs_live_PublicFixture',rid='55555555-5555-4555-8555-555555555555',pi='pi_PublicFixture';
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>Array.from({length:5},(_,j)=>({id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14],issues:[]})));
const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date().toISOString(),packages});
async function rehearse(tier,connections){
 const p=retailPlans[tier],amount=p.prices[connections-1],cost=costs[tier][connections-1],native=await isolatedPostgres({tls:true});
 const db={query:(...args)=>native.admin.query(...args),exec:s=>native.admin.query(s)};
 try{
  const {q}=await prepare({db,uid,admin,revision,packages,mapping});
  if(process.argv.includes('--paid-choice-extension')){
   await db.exec("create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;set ks.paid_choice_disposable_ack='synthetic-paid-choice-native-v1'");
   for(const name of ['ks-paid-choice-native-candidate.sql','ks-paid-choice-activation-native-candidate.sql'])await db.exec(await readFile(new URL('../sql/'+name,import.meta.url),'utf8'));
  }
  const customer=(await q("select to_jsonb(u) as v from auth.users u where id=$1",[uid]))[0].v;
  const operator=(await q("select to_jsonb(u) as v from auth.users u where id=$1",[admin]))[0].v;
  const svc=await native.connect('authenticator');await svc.query('set role service_role');
  const funcs=new Set(['ks_public_checkout_recovery_candidates','ks_release_expired_public_checkout','ks_reserve_public_new_checkout','ks_bind_public_new_checkout','ks_record_paid_checkout','ks_paid_order_route_candidate','ks_assert_preview_new_customer','ks_read_verified_live_payment_status','ks_find_live_login_reference','ks_read_verified_live_login']);
  const tables=new Set(['ks_live_checkout_requests','ks_setup_purchase_intents','ks_payment_receipts','ks_setup_order_queue','profiles']);
  const rpc=async(name,args)=>{
    assert(funcs.has(name),'unapproved service RPC '+name);
    const vals=Object.values(args).map(v=>v&&typeof v==='object'&&!Array.isArray(v)?JSON.stringify(v):v);
    const fields=Object.keys(args).map((k,i)=>{assert(/^p_[a-z_]+$/.test(k));return k+' => $'+(i+1);});
    try{return {data:(await svc.query('select public.'+name+'('+fields.join(',')+') as v',vals)).rows[0].v};}catch(e){console.log('fixture RPC rejected:',name,e.message);return {error:true};}
  };
  const auth={auth:{async getUser(t){return {data:{user:t==='customer'?customer:t==='operator'?operator:null}};},admin:{async getUserById(id){return {data:{user:id===uid?customer:null}};}}}};
  const database={...auth,rpc,from(table){assert(tables.has(table));const filters=[];const chain={eq(k,v){assert(/^[a-z_]+$/.test(k));filters.push([k,v]);return chain;},async maybeSingle(){try{const rows=(await svc.query('select to_jsonb(t) as v from public.'+table+' t where '+filters.map(([k],i)=>k+'=$'+(i+1)).join(' and '),filters.map(x=>x[1]))).rows;return {data:rows[0]?.v??null};}catch(e){console.log('fixture table rejected:',table,e.message);return {error:true};}}};return {select(){return chain;}};}};
  const env={VERCEL_ENV:'production',KS_LIVE_PILOT_RELEASE_MODE:'automatic',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',
    KS_CHECKOUT_INTENT_ENABLED:'true',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_CHECKOUT_ROUTE_ENABLED:'true',KS_LIVE_CUSTOMER_ADMISSION_ENABLED:'true',
    KS_LIVE_PAYMENT_STATUS_ENABLED:'true',KS_LIVE_CREDENTIAL_ENABLED:'true',KS_LIVE_WORKER_ENABLED:'true',KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_LIVE_EMAIL_ENABLED:'true',KS_LIVE_OPERATOR_ROUTE_ENABLED:'false',
    KS_PUBLIC_CATALOG_POLICY_ENABLED:'true',KS_PUBLIC_CHECKOUT_ENABLED:'true',KS_PUBLIC_CATALOG_DAILY_UNITS:'47000000',VITE_KS_PUBLIC_CATALOG_UI:'1',VITE_KS_LIVE_PILOT_UI:'0',
    KS_LIVE_OPERATOR_ID:admin,KS_LIVE_LOGIN_KEY_ID:'fixture-live',KS_LIVE_LOGIN_ENCRYPTION_KEY:Buffer.alloc(32,8).toString('base64'),KS_LIVE_APPROVAL_KEY:Buffer.alloc(32,7).toString('base64'),KS_AUTO_WORKER_DB_PASSWORD:'a'.repeat(96),KS_LIVE_WORKER_DB_PASSWORD:'b'.repeat(96),KS_LIVE_WORKER_DB_CA_B64:Buffer.from(native.ca).toString('base64')};
  // Synthetic SDK only for signature generation/verification. No request is ever sent.
  const realStripe=new Stripe('sk_test_fixture_only');let session,creates=0,providerCreates=0,emails=0,balance=cost+2,providerLine,generatedLogin;
  const stripe={webhooks:realStripe.webhooks,checkout:{sessions:{async create(params,opts){creates++;assert(opts.idempotencyKey.startsWith('ks_checkout_live_v1_'));session={id:sid,object:'checkout.session',livemode:true,mode:'payment',status:'open',payment_status:'unpaid',payment_intent:null,subscription:null,after_expiration:null,recovered_from:null,payment_link:null,invoice:null,currency:'usd',amount_total:params.line_items[0].price_data.unit_amount,amount_subtotal:params.line_items[0].price_data.unit_amount,metadata:params.metadata,client_reference_id:params.client_reference_id,customer_email:params.customer_email,expires_at:params.expires_at,url:'https://checkout.stripe.com/c/pay/'+sid};return {id:sid};},async retrieve(id){assert.equal(id,sid);return structuredClone(session);}}}};
  const provider={async snapshot(){return {checkedAt:Date.now(),account:{id:'123',credits:balance},packages};},async account(){return {id:'123',credits:balance};},async create(review,login){providerCreates++;assert.equal(review.creditCostUnits,String(cost*1000000));assert.equal(review.connections,connections);assert.equal(review.packageMonths,p.months);generatedLogin=login;balance-=Number(review.creditCostUnits)/1000000;assert.equal(balance,2);providerLine={id:'987',username:login.username,passwordVerified:true,resellerId:review.resellerId,packageId:review.packageId,connections:review.connections,trial:false,enabled:true,adminEnabled:true,bouquetIds:review.bouquetIds,expiresAt:new Date(Date.now()+p.months*30*86400000).toISOString()};return providerLine;},async line(id,login){assert.equal(id,providerLine.id);assert.deepEqual(login,generatedLogin);return providerLine;}};
  const req=(body,token='customer',method='POST')=>({method,headers:{authorization:'Bearer '+token,origin:'https://www.kristalstream.com','content-type':'application/json'},body,query:body});
  const invoke=async(handler,r)=>{const res={setHeader(){},status(s){this.code=s;return this;},json(v){this.value=v;}};await handler(r,res);return res;};
  const checkout=createVerifiedCheckoutRoute({env,auth,admin:database,stripe,publicProviderFactory:async()=>provider});
  const status=createLivePaymentStatus({env,auth,admin:database,stripe}),credential=createVerifiedLiveCredentialReader({env,auth,admin:database,stripe});
  const order={plan:tier,connections,interval:p.interval,price:amount/100,purchaseKind:'new_service',checkoutRequestId:rid};
  let result=await invoke(checkout,req(order));assert.equal(result.code,503);assert.equal(creates,0);
  await db.exec("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()+interval '4 hours';update ks_auto_execution_gateway.dispatch_policy set scope='public_catalog_v1',enabled=true,public_checkout_enabled=true,max_order_units=47000000,max_daily_units=47000000,min_reserve_units=2000000,max_daily_orders=3");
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
  // Production code path, actual native worker session identity and real local
  // TLS verification. Inject only the local DB connector plus Stripe/Roomba/mail
  // fixtures; the fixed production endpoint is explicitly never contacted.
  const run=createProductionAutomaticRuntime({env,dependencies:()=>({admin:database,stripe}),connect:async opts=>{
    assert.equal(opts.user,'ks_auto_order_worker.jvmaliylbifeboxavrox');const c=await native.connect('ks_auto_order_worker',true);
    assert.equal(c.connection.stream.encrypted,true);assert.equal(c.connection.stream.authorized,true);
    const orig=c.query.bind(c);c.query=async(...args)=>{try{return await orig(...args)}catch(e){console.log('worker fixture SQL rejected:',String(args[0]).slice(0,140),e.message);throw e;}};
    return c;},providerFactory:()=>provider,sendFactory:()=>async({payload,idempotencyKey})=>{emails++;assert.equal(idempotencyKey,'ks-live-confirmation/v1/'+sid);assert.deepEqual(payload.to,[customer.email]);assert(!payload.text.includes(generatedLogin.password));return {id:'fixture_email_id'};}});
  const outcome=await wakeAfterVerifiedReceipt({env,result:receipt,run});
  if(outcome.state!=='completed')console.log('diagnostic',outcome,await q("select state from public.ks_live_provisioning_attempts"),await q("select count(*)::int as n from ks_auto_execution_gateway.dispatch_ledger"));
  assert.equal(outcome.state,'completed');
  assert.equal(providerCreates,1);assert.equal(balance,2);assert.equal(emails,1);
  assert.equal((await run()).state,'no_order');assert.equal(providerCreates,1);assert.equal(emails,1);
  const v=(await q("select (select count(*)::int from public.iptv_customers) as crm,(select count(*)::int from public.iptv_payments) as payments,(select count(*)::int from public.ks_live_streaming_logins) as logins,(select count(*)::int from public.ks_live_confirmation_outbox) as emails,(select count(*)::int from public.ks_live_reseller_dispatches) as locks,(select sum(cost_units)::bigint::text from ks_auto_execution_gateway.dispatch_ledger) as units,(select count(*)::int from ks_auto_execution_gateway.dispatch_ledger) as dispatches"))[0];
  assert.deepEqual(v,{crm:1,payments:1,logins:1,emails:1,locks:0,units:String(cost*1000000),dispatches:1});
  assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'setup_complete');
  assert.deepEqual((await invoke(credential,req({},'customer','GET'))).value,{accountId:uid,reference:sid});
  const safe=await invoke(credential,req({sessionId:sid},'customer','GET'));assert.equal(safe.value.ready,true);assert(!Object.hasOwn(safe.value,'login'));
  const revealed=await invoke(credential,req({sessionId:sid}));assert.equal(revealed.code,200);assert.deepEqual(revealed.value.login,generatedLogin);
  assert.equal((await invoke(credential,req({sessionId:sid},'operator'))).code,404);
  if(process.argv.includes('--paid-choice-extension')){
   assert.equal((await q('select count(*)::int n from ks_paid_choice_private.activation_bindings'))[0].n,0);
   const version=(await q("select login_envelope->>'version' as v from public.ks_live_provisioning_attempts"))[0].v;
   assert.equal(version,'1');
   console.log('PASS original v1 checkout, billing and credential reader with new extension installed');
  }
  if(process.argv.includes('--paid-choice-locked-release')){
   assert(!process.argv.includes('--paid-choice-extension'));
   await lockedReleaseRehearsal({native,db,q,
    verifyLegacy:async()=>{assert.equal((await invoke(status,req({sessionId:sid}))).value.state,'setup_complete');const v=await invoke(credential,req({sessionId:sid}));assert.equal(v.code,200);assert.deepEqual(v.value.login,generatedLogin);assert.equal((await invoke(credential,req({sessionId:sid},'operator'))).code,404);},
    verifyWorker:async()=>{assert.equal((await run()).state,'no_order');assert.equal(providerCreates,1);assert.equal(emails,1);}
   });
  }
  session.payment_intent.latest_charge.refunded=true;assert.equal((await invoke(status,req({sessionId:sid}))).code,503);assert.equal((await invoke(credential,req({sessionId:sid}))).code,503);
  await db.exec("update ks_auto_execution_gateway.control set enabled=false;update ks_auto_execution_gateway.dispatch_policy set enabled=false,public_checkout_enabled=false");
  assert.equal((await run()).state,'locked');
  console.log('PASS public complete native purchase '+tier+' '+connections+' — '+amount+' cents; '+cost+' simulated credits; exact reserve; duplicate receipt and dispatch suppressed; login and email verified');
 }finally{await native.close();}
}
const args=process.argv.slice(2);
let n=0;
for(const [tier] of Object.entries(retailPlans))for(let c=1;c<=5;c++){
 if(args.length&&!(tier===args[0]&&c===Number(args[1])))continue;
 await rehearse(tier,c);n++;
}
console.log('PASS '+n+' public complete native purchase workflows; real isolated PostgreSQL roles/TLS, simulated Stripe/XUI/mail only.');

