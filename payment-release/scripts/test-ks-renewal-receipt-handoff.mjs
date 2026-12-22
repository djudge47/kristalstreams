import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveWebhookCandidate } from '../_server/ks-live-webhook-candidate.js';
import { createLiveBindingReader } from '../_server/ks-preview-payment-adapter.js';
import { createRenewalReceiptHandoff, reviewPreparedSamePackageRenewal } from '../_server/ks-renewal-receipt-handoff.js';

const owner='a0000000-0000-4000-8000-000000000001', customer='a0000000-0000-4000-8000-000000000002',
  operation='a0000000-0000-4000-8000-000000000003', request='a0000000-0000-4000-8000-000000000004';
const reference='cs_live_FictionalRenewal', stamp=Date.parse('2026-12-22T08:00:00Z'), checked=new Date(stamp).toISOString();
const expiry='2027-01-22T08:00:00Z';
function fixture(){
 const calls=[], reads=[];
 const row={user_id:owner,request_id:request,livemode:true,tier:'bronze',connections:1,duration_days:30,amount_cents:2000,
  currency:'usd',kind:'renewal',return_origin:'https://kristalstream.com',customer_email:'fictional@example.invalid',
  binding_version:2,renewal_customer_id:customer,renewal_external_id:123,created_epoch:stamp/1000,
  expires_epoch:stamp/1000+3600,checkout_session_id:reference,bound_at:checked};
 const intent={checkout_session_id:reference,user_id:owner,kind:'renewal',new_service_attested:false,source:'authenticated_checkout',captured_at:checked};
 const session={id:reference,livemode:true,object:'checkout.session',mode:'payment',status:'complete',payment_status:'paid',
  client_reference_id:owner,customer_email:row.customer_email,expires_at:row.expires_epoch,currency:'usd',amount_total:2000,amount_subtotal:2000,
  metadata:{user_id:owner,plan:'bronze',interval:'monthly',price:'20',connections:'1',duration_days:'30',checkout_binding_version:'2',
    checkout_request_id:request,purchase_kind:'renewal',renewal_customer_id:customer},
  payment_intent:{id:'pi_Fictional',status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,
    latest_charge:{id:'ch_Fictional',livemode:true,payment_intent:'pi_Fictional',amount:2000,currency:'usd',paid:true,captured:true,
      refunded:false,amount_refunded:0,disputed:false}}};
 const state={route:'renewal_review',review:'awaiting_verification',order:'awaiting_activation',invalidSignature:false,
  failPrepare:false,allowRenewal:true,recorded:false};
 const env={VERCEL_ENV:'production',KS_RENEWAL_RECEIPT_HANDOFF_ENABLED:'true',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true',
  KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false'};
 const b={purpose:'paid-renewal-review/v1',reference,userId:owner,customerId:customer,paymentIntentId:'pi_Fictional',
  lineId:'123',username:'fictional_customer',tier:'bronze',connections:1,amountCents:2000,durationDays:30,currency:'usd',
  currentConnections:1,currentPackageName:'1 month + 1 connection',currentExpiresAt:expiry,ownerConfirmedAt:checked};
 const admin={
  from(table){reads.push(table);return {select(){return this},eq(){return this},async maybeSingle(){return {data:table==='ks_live_checkout_requests'?row:intent}}};},
  async rpc(name,p){
   calls.push(name);
   if(name==='ks_record_paid_checkout'){assert.equal(p.p_session_id,reference);state.recorded=true;
    return {data:{ok:true,payment_recorded:true,test_mode:false,activated:false,provider_activated:false,order_queued:true,
      receipt_reference:reference,account_id:owner,order_status:state.order}};}
   if(name==='ks_route_paid_order'){assert.equal(state.recorded,true);return {data:{ok:true,reference,account_id:owner,test_mode:false,
      replayed:false,request_kind:'renewal',destination:state.route,reason:state.route==='renewal_review'?'approved_service_link':'service_link_stale',routed_at:checked}};}
   if(name==='ks_prepare_paid_renewal_review'){if(state.failPrepare)return {error:true};return {data:{reference,accountId:owner,
      operationId:operation,state:state.review,reason:state.review==='awaiting_verification'?'binding_matches':'ownership_or_service_changed',
      preparedAt:checked,replayed:false,mayDispatch:false,providerActivated:false}};}
   if(name==='ks_check_paid_renewal_review')return {data:{reference,accountId:owner,operationId:operation,state:state.review,
      reason:state.review==='awaiting_verification'?'binding_matches':'ownership_or_service_changed',fingerprint:'a'.repeat(64),
      binding:b,mayDispatch:false,providerActivated:false}};
   assert.fail('unexpected RPC '+name);
  }};
 const stripe={webhooks:{async constructEventAsync(){if(state.invalidSignature)throw Error();return {id:'evt_Fictional',livemode:true,
  type:'checkout.session.completed',data:{object:{id:reference,object:'checkout.session',livemode:true}}}}},
  checkout:{sessions:{async retrieve(id,opts){assert.equal(id,reference);assert.deepEqual(opts.expand,['payment_intent.latest_charge']);return session}}}};
 const snapshot={checkedAt:checked,line:{id:'123',username:b.username,resellerId:'5',packageId:'10',expiresAt:expiry,connections:1,
  bouquetIds:[1,60,63],enabled:true,adminEnabled:true,trial:false},account:{id:'5',credits:100},
  packages:[{id:'10',name:b.currentPackageName,maxConnections:1,paid:{count:1,unit:'months',credits:1},trial:null,issues:[],bouquets:[1,60,63]}]};
 const run=()=>createLiveWebhookCandidate({enabled:true,stripe,signingSecret:'whsec_fictional',bindings:createLiveBindingReader(admin,{allowRenewal:state.allowRenewal}),
  admin,renewalHandoff:createRenewalReceiptHandoff({env})})({method:'POST',rawBody:Buffer.from('{}'),signature:'fictional'});
 return {run,calls,reads,row,intent,session,state,env,admin,b,snapshot};
}
test('verified v2 receipt records, routes, and prepares a single durable review; no new-service wake code',async()=>{
 const f=fixture();assert.deepEqual(await f.run(),{status:200,body:{code:'renewal_receipt_recorded'}});
 assert.deepEqual(f.calls,['ks_record_paid_checkout','ks_route_paid_order','ks_prepare_paid_renewal_review']);
});
test('lost prepare acknowledgement allows same-reference replay',async()=>{
 const f=fixture();f.state.failPrepare=true;assert.equal((await f.run()).status,503);assert.equal(f.state.recorded,true);
 f.state.failPrepare=false;assert.equal((await f.run()).body.code,'renewal_receipt_recorded');
 assert.equal(f.calls.filter(c=>c==='ks_record_paid_checkout').length,2);
});
test('stale link records payment but does not prepare a dispatch',async()=>{
 const f=fixture();f.state.route='manual_review';assert.equal((await f.run()).body.code,'renewal_review_required');
 assert.deepEqual(f.calls,['ks_record_paid_checkout','ks_route_paid_order']);
});
test('completed receipt replay never reopens paid review',async()=>{
 const f=fixture();f.state.order='setup_complete';assert.equal((await f.run()).body.code,'renewal_receipt_recorded');
 assert.deepEqual(f.calls,['ks_record_paid_checkout']);
});
for(const [name,change] of [
 ['disabled receipt handoff',f=>delete f.env.KS_RENEWAL_RECEIPT_HANDOFF_ENABLED],
 ['default binding reader',f=>f.state.allowRenewal=false],
 ['invalid signature',f=>f.state.invalidSignature=true],
 ['tampered target',f=>f.session.metadata.renewal_customer_id=owner],
 ['mismatched owner',f=>f.session.metadata.user_id=customer],
 ['refunded payment',f=>f.session.payment_intent.latest_charge.refunded=true],
 ['disputed payment',f=>f.session.payment_intent.latest_charge.disputed=true],
 ['not settled',f=>f.session.payment_intent.status='processing'],
 ['unverified purchase intent',f=>f.intent.new_service_attested=true],
 ['old renewal binding',f=>f.row.binding_version=1],
]){
 test(name+' is rejected before receipt recording',async()=>{const f=fixture();change(f);assert.notEqual((await f.run()).status,200);assert.deepEqual(f.calls,[]);});
}
test('provider snapshot prepares same-package evidence but cannot authorize dispatch',async()=>{
 const f=fixture();const result=await reviewPreparedSamePackageRenewal({admin:f.admin,provider:{snapshot:async()=>f.snapshot},
 reference,ownerId:owner,operationId:operation,now:()=>stamp});
 assert.equal(result.state,'awaiting_execution_policy');assert.equal(result.mayDispatch,false);
 assert.deepEqual(f.calls,['ks_check_paid_renewal_review','ks_check_paid_renewal_review']);
});
test('changed package requires review despite a compatible catalog',async()=>{
 const f=fixture();f.b.tier='silver';f.b.amountCents=4500;f.b.durationDays=90;
 f.snapshot.packages.push({id:'11',name:'3 months + 1 connection',maxConnections:1,paid:{count:3,unit:'months',credits:3},trial:null,issues:[],bouquets:[1,60,63]});
 const result=await reviewPreparedSamePackageRenewal({admin:f.admin,provider:{snapshot:async()=>f.snapshot},
 reference,ownerId:owner,operationId:operation,now:()=>stamp});
 assert.deepEqual(result,{state:'review_required',mayDispatch:false});
});
