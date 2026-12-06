import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { createReleaseCore, releaseEnabled, wakeAfterVerifiedReceipt } from '../_server/ks-production-webhook.js';
const sdk=new Stripe('sk_test_OFFLINE_FIXTURE_ONLY'),secret='whsec_OFFLINE_FIXTURE_ONLY';
const uid='11111111-1111-4111-8111-111111111111',rid='22222222-2222-4222-8222-222222222222',sid='cs_live_ReleaseFixture',epoch=1700000000;
const row={checkout_session_id:sid,user_id:uid,request_id:rid,binding_version:1,livemode:true,tier:'bronze',connections:1,duration_days:30,amount_cents:2000,currency:'usd',kind:'new_service',return_origin:'https://kristalstream.com',customer_email:'fixture@example.invalid',created_epoch:epoch,expires_epoch:epoch+3600,bound_at:new Date(epoch*1000).toISOString(),renewal_customer_id:null,renewal_external_id:null};
const intent={checkout_session_id:sid,user_id:uid,kind:'new_service',new_service_attested:true,source:'authenticated_checkout',captured_at:row.bound_at};
const session={id:sid,livemode:true,client_reference_id:uid,customer_email:row.customer_email,expires_at:row.expires_epoch,mode:'payment',status:'complete',payment_status:'paid',currency:'usd',amount_total:2000,amount_subtotal:2000,metadata:{user_id:uid,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20',checkout_binding_version:'1',checkout_request_id:rid,purchase_kind:'new_service'},payment_intent:{id:'pi_ReleaseFixture',status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_ReleaseFixture',livemode:true,payment_intent:'pi_ReleaseFixture',amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
const payload=JSON.stringify({id:'evt_ReleaseFixture',livemode:true,type:'checkout.session.completed',data:{object:{object:'checkout.session',id:sid,livemode:true}}});
const request={method:'POST',rawBody:Buffer.from(payload),signature:sdk.webhooks.generateTestHeaderString({payload,secret})};
function fixture({fresh=session,saved=row,purchase=intent,enabled=true}={}){
 let writes=0;const admin={from(table){assert(['ks_live_checkout_requests','ks_setup_purchase_intents'].includes(table));const result=table==='ks_live_checkout_requests'?saved:purchase;const filters=[];const q={eq(k,v){filters.push([k,v]);return q;},async maybeSingle(){return {data:result&&filters.every(([k,v])=>result[k]===v)?result:null,error:null};}};return {select(){return q;}};},async rpc(name,p){assert.equal(name,'ks_record_paid_checkout');assert.equal(p.p_session_id,sid);writes++;return {data:{ok:true,payment_recorded:true,test_mode:false,activated:false,provider_activated:false,order_queued:true,receipt_reference:sid,account_id:uid,order_status:'awaiting_activation'},error:null};}};
 const stripe={webhooks:sdk.webhooks,checkout:{sessions:{async retrieve(id,opts){assert.equal(id,sid);assert.deepEqual(opts,{expand:['payment_intent.latest_charge']});return fresh;}}}};
 return {handle:createReleaseCore({enabled,stripe,admin,signingSecret:secret}),writes:()=>writes};
}
assert.equal(releaseEnabled({}),false);assert.equal(releaseEnabled({VERCEL_ENV:'preview',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true'}),false);assert.equal(releaseEnabled({VERCEL_ENV:'production',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'false'}),false);
for(const [name,opts,status,writes] of [['valid immutable binding',{},200,1],['locked',{enabled:false},503,0],['wrong request',{fresh:{...session,metadata:{...session.metadata,checkout_request_id:uid}}},503,0],['wrong email',{fresh:{...session,customer_email:'wrong@example.invalid'}},503,0],['wrong expiry',{fresh:{...session,expires_at:epoch}},503,0],['wrong version',{fresh:{...session,metadata:{...session.metadata,checkout_binding_version:'2'}}},503,0],['wrong purchase kind',{fresh:{...session,metadata:{...session.metadata,purchase_kind:'renewal'}}},503,0],['missing purchase intent',{purchase:null},503,0],['mismatched intent capture',{purchase:{...intent,captured_at:new Date((epoch+1)*1000).toISOString()}},503,0]]){
 const f=fixture(opts);assert.equal((await f.handle(request)).status,status,name);assert.equal(f.writes(),writes,name);console.log('PASS '+name);
}
console.log('PASS release adapter strict binding tests; mock writes only');

const autoEnv={VERCEL_ENV:'production',KS_LIVE_PILOT_RELEASE_MODE:'automatic',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_WORKER_ENABLED:'true',KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_OPERATOR_ROUTE_ENABLED:'false'};
let wakes=0;
const run=async()=>{wakes++;return {state:'completed',privateCredential:'not returned'};};
const valid=await fixture().handle(request);
assert.equal(valid.body.code,'receipt_recorded');
for(const patch of [{VERCEL_ENV:'preview'},{KS_LIVE_PILOT_RELEASE_MODE:'receipt'},{KS_LIVE_RUNTIME_ENABLED:'false'},{KS_LIVE_PROVIDER_WRITE_ENABLED:'false'},{KS_LIVE_OPERATOR_ROUTE_ENABLED:'true'},{KS_AUTO_EXECUTION_CANDIDATE:'fixture'}])assert.deepEqual(await wakeAfterVerifiedReceipt({env:{...autoEnv,...patch},result:valid,run}),{state:'not_triggered'});
for(const requestChange of [{signature:'bad'},{method:'GET'}])assert.deepEqual(await wakeAfterVerifiedReceipt({env:autoEnv,result:await fixture().handle({...request,...requestChange}),run}),{state:'not_triggered'});
for(const bad of [{status:200,body:{code:'event_ignored'}},{status:200,body:{code:'awaiting_async_payment'}},{status:503,body:{code:'receipt_recorded'}},undefined])assert.deepEqual(await wakeAfterVerifiedReceipt({env:autoEnv,result:bad,run}),{state:'not_triggered'});
assert.equal(wakes,0);
assert.deepEqual(await wakeAfterVerifiedReceipt({env:autoEnv,result:valid,run}),{state:'completed'});
assert.equal(wakes,1);
assert.deepEqual(await wakeAfterVerifiedReceipt({env:autoEnv,result:valid,run:async()=>{throw Error('private detail')}}),{state:'requires_review'});
assert.equal(valid.body.code,'receipt_recorded');
console.log('PASS payment-triggered automatic worker: signed verified receipt only, production automatic mode only, failure preserves recorded receipt, no live spending');
