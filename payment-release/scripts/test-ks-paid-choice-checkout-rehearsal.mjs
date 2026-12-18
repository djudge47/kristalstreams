import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {createPaidChoiceCheckoutRehearsal} from '../_server/ks-paid-choice-checkout-rehearsal.js';
import {readPaidChoiceForFulfillmentRehearsal} from '../_server/ks-paid-choice-fulfillment-rehearsal.js';

const owner=randomUUID(),other=randomUUID(),epoch=1700000000,now=()=>epoch*1000;
const custom={mode:'custom',displayName:'Family Room',username:'FixtureViewer26',password:'FixtureLogin1234'};
const generated={mode:'generated',displayName:'Living Room'};
const env={VERCEL_ENV:'production',KS_CHECKOUT_INTENT_ENABLED:'true',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',
 KS_LIVE_PILOT_RELEASE_MODE:'automatic',KS_LIVE_WORKER_ENABLED:'true',KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_OPERATOR_ROUTE_ENABLED:'false',KS_LIVE_CUSTOMER_ADMISSION_ENABLED:'true',
 KS_PUBLIC_CATALOG_POLICY_ENABLED:'true',KS_PUBLIC_CHECKOUT_ENABLED:'true',KS_PUBLIC_CATALOG_DAILY_UNITS:'47000000',VITE_KS_PUBLIC_CATALOG_UI:'1',
 KS_PAID_CHOICE_REHEARSAL:'fixture-only',KS_LIVE_LOGIN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),KS_LIVE_LOGIN_KEY_ID:'fixture'};
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>p.prices.map((_,j)=>({id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14],issues:[]})));
const req=(choice=custom,requestId=randomUUID(),patch={},token='fixture-owner')=>({method:'POST',headers:{origin:'https://kristalstream.com',authorization:'Bearer '+token},body:{plan:'bronze',connections:1,price:20,interval:'monthly',purchaseKind:'new_service',checkoutRequestId:requestId,...(choice===null?{}:{credentialChoice:choice}),...patch}});
const key=(u,id)=>u+':'+id;
const copy=v=>structuredClone(v);

// Fixture models the future DB transaction as a synchronous, indivisible map
// operation. It is not evidence of Postgres isolation or deployed privileges.
function fixture(opts={}){
 const rows=new Map(),choices=new Map(),intents=new Map(),receipts=new Map(),stripeSessions=new Map(),stripeByKey=new Map(),calls=[],stripeParameters=[];
 let creates=0,providerReads=0;
 const admin={from(table){
  const source=table==='ks_live_checkout_requests'?rows:table==='ks_setup_purchase_intents'?intents:null;
  if(!source)throw Error('unexpected fixture table');const criteria={};
  const builder={select(){return builder;},eq(k,v){criteria[k]=v;return builder;},async maybeSingle(){const found=[...source.values()].filter(row=>Object.entries(criteria).every(([k,v])=>row[k]===v));return {data:found.length===1?copy(found[0]):null,error:found.length>1};}};return builder;
 },async rpc(name,args){
  calls.push({name,args:copy(args)});
  const k=key(args.p_user_id,args.p_request_id);
  if(name==='ks_public_checkout_recovery_candidates')return {data:{released:opts.expired??null,candidates:[]}};
  if(name==='ks_reserve_public_new_checkout_with_choice'){
   if(opts.storageFailure)return {error:{code:'fixture_failure'}};
   let row=rows.get(k),c=choices.get(k);
   if(row&&!c||!row&&c||!row&&!args.p_choice_envelope)return {error:{code:'choice_required'}};
   if(!row){
    const p=retailPlans[args.p_tier];
    row={user_id:args.p_user_id,request_id:args.p_request_id,livemode:true,binding_version:1,tier:args.p_tier,connections:args.p_connections,duration_days:p.days,amount_cents:p.prices[args.p_connections-1],currency:'usd',kind:'new_service',return_origin:args.p_origin,customer_email:args.p_email,created_epoch:epoch,expires_epoch:epoch+3600,checkout_session_id:null,renewal_customer_id:null,renewal_external_id:null};
    c={choice_id:randomUUID(),owner_id:args.p_user_id,request_id:args.p_request_id,order_digest:args.p_order_digest,checkout_session_id:null,envelope:copy(args.p_choice_envelope)};
    rows.set(k,row);choices.set(k,c);
   }
   if(c.order_digest!==args.p_order_digest)return {error:{code:'choice_binding_changed'}};
   const result=copy({request:row,reservation:c});
   if(opts.corruptReservation)result.reservation.owner_id=other;
   return {data:result};
  }
  if(name==='ks_bind_public_new_checkout_with_choice'){
   if(opts.bindFailure)return {error:{code:'fixture_failure'}};
   const row=rows.get(k),c=choices.get(k);
   if(!row||!c||c.choice_id!==args.p_choice_id||c.order_digest!==args.p_order_digest||(row.checkout_session_id&&row.checkout_session_id!==args.p_session_id))return {error:{code:'choice_binding_changed'}};
   row.checkout_session_id=args.p_session_id;c.checkout_session_id=args.p_session_id;row.bound_at=new Date(now()).toISOString();
   const intent={checkout_session_id:args.p_session_id,user_id:row.user_id,kind:'new_service',new_service_attested:true,source:'authenticated_checkout',captured_at:row.bound_at};intents.set(args.p_session_id,intent);
   return {data:copy({request:row,reservation:c,intent})};
  }
  if(name==='ks_read_paid_checkout_choice_for_fulfillment'){
   const c=choices.get(key(args.p_owner,args.p_request_id)),receipt=receipts.get(args.p_session_id);
   if(!c||!receipt||c.checkout_session_id!==args.p_session_id||receipt.payment_intent_id!==args.p_payment_intent_id||c.order_digest!==args.p_order_digest)return {error:{code:'receipt_or_choice_required'}};
   return {data:copy({receipt,reservation:c})};
  }
  throw Error('Unexpected fixture RPC: '+name);
 }};
 const stripe={checkout:{sessions:{async create(params,{idempotencyKey}){
  stripeParameters.push(copy(params));
  if(stripeByKey.has(idempotencyKey))return {id:stripeByKey.get(idempotencyKey)};
  creates++;const id='cs_live_Fixture'+creates;stripeByKey.set(idempotencyKey,id);
  const cents=params.line_items[0].price_data.unit_amount;
  stripeSessions.set(id,{id,object:'checkout.session',livemode:true,mode:'payment',status:'open',payment_status:'unpaid',client_reference_id:params.client_reference_id,customer_email:params.customer_email,expires_at:params.expires_at,currency:'usd',amount_subtotal:cents,amount_total:cents,metadata:params.metadata,url:'https://checkout.stripe.com/c/pay/'+id});
  return {id};
 },async retrieve(id){const s=stripeSessions.get(id);if(!s)throw Error('unknown fixture session');return copy(s);}}}};
 const auth={auth:{async getUser(token){if(!['fixture-owner','fixture-other','fixture-unconfirmed'].includes(token))return {error:true};return {data:{user:{id:token==='fixture-other'?other:owner,email:'fixture@example.invalid',email_confirmed_at:token==='fixture-unconfirmed'?null:new Date(now()).toISOString(),is_anonymous:false}}};}}};
 const providerFactory=async()=>({async snapshot(){providerReads++;return {checkedAt:now(),account:{id:'123',credits:100},packages};},create(){throw Error('provider write forbidden');}});
 const fixtureEnv={...env,...opts.env};
 function settle(id,{receipt=true}={}){
  const s=stripeSessions.get(id);assert.ok(s);s.status='complete';s.payment_status='paid';const cents=s.amount_total,pi='pi_Fixture'+id;
  s.payment_intent={id:pi,status:'succeeded',livemode:true,currency:'usd',amount:cents,amount_received:cents,latest_charge:{id:'ch_Fixture'+id,livemode:true,payment_intent:pi,amount:cents,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}};
  // Stripe identifiers are alphanumeric after the prefix.
  s.payment_intent.id='pi_Fixture'+id.replace(/_/g,'');s.payment_intent.latest_charge.id='ch_Fixture'+id.replace(/_/g,'');s.payment_intent.latest_charge.payment_intent=s.payment_intent.id;
  const m=s.metadata;if(receipt)receipts.set(id,{checkout_session_id:id,payment_intent_id:s.payment_intent.id,user_id:m.user_id,livemode:true,tier:m.plan,connections:Number(m.connections),duration_days:Number(m.duration_days),amount_cents:cents,currency:'usd'});
 }
 return {rows,choices,intents,receipts,stripeSessions,calls,stripeParameters,settle,providerReads:()=>providerReads,creates:()=>creates,checkout:createPaidChoiceCheckoutRehearsal({env:fixtureEnv,auth,admin,stripe,providerFactory,now}),read:(reference,ownerId=owner)=>readPaidChoiceForFulfillmentRehearsal({env:fixtureEnv,admin,stripe,ownerId,reference})};
}

test('new paid custom choice is reserved before Stripe and never appears in Stripe or checkout response',async()=>{
 const f=fixture(),r=req(),result=await f.checkout(r);
 assert.match(result.reference,/^cs_live_Fixture/);assert.equal(f.creates(),1);assert.equal(f.choices.size,1);
 assert.deepEqual(f.calls.map(c=>c.name),['ks_public_checkout_recovery_candidates','ks_reserve_public_new_checkout_with_choice','ks_bind_public_new_checkout_with_choice']);
 for(const secret of [custom.username,custom.password,custom.displayName]){
  assert.equal(JSON.stringify(result).includes(secret),false);assert.equal(JSON.stringify(f.stripeParameters).includes(secret),false);assert.equal(JSON.stringify(f.calls).includes(secret),false);
 }
 const c=[...f.choices.values()][0];assert.equal(c.checkout_session_id,result.reference);assert.equal(c.owner_id,owner);
});
test('explicit generated selection works without generating a streaming login',async()=>{
 const f=fixture();await f.checkout(req(generated));assert.equal(f.choices.size,1);assert.equal(f.creates(),1);
});
test('an identical retry, or authenticated resume without secret re-entry, uses the same payment session',async()=>{
 const f=fixture(),id=randomUUID();const a=await f.checkout(req(custom,id));const c=copy([...f.choices.values()][0]);
 assert.deepEqual(await f.checkout(req(custom,id)),a);assert.deepEqual(await f.checkout(req(null,id,{checkoutReference:a.reference})),a);
 assert.equal(f.creates(),1);assert.deepEqual([...f.choices.values()][0],c);
});
test('changed password or generated mode on an existing request cannot change the saved choice or create a payment',async()=>{
 const f=fixture(),id=randomUUID();await f.checkout(req(custom,id));const c=copy([...f.choices.values()][0]);
 for(const choice of [{...custom,password:'AnotherFixture123'},generated])await assert.rejects(()=>f.checkout(req(choice,id)),/selection needs review/);
 assert.deepEqual([...f.choices.values()][0],c);assert.equal(f.creates(),1);
});
test('concurrent different choices preserve exactly one selection and one Stripe session',async()=>{
 const f=fixture(),id=randomUUID();const results=await Promise.allSettled([f.checkout(req(custom,id)),f.checkout(req({...custom,password:'AnotherFixture123'},id))]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected').length,1);assert.equal(f.choices.size,1);assert.equal(f.creates(),1);
});
test('concurrent identical requests share the idempotent Stripe session',async()=>{
 const f=fixture(),id=randomUUID();const [a,b]=await Promise.all([f.checkout(req(custom,id)),f.checkout(req(custom,id))]);assert.deepEqual(a,b);assert.equal(f.creates(),1);assert.equal(f.choices.size,1);
});
test('old request without credential reservation cannot be retrofitted, and new resume without choice is denied',async()=>{
 const f=fixture(),id=randomUUID();f.rows.set(key(owner,id),{legacy:true});
 await assert.rejects(()=>f.checkout(req(custom,id)),/selection needs review/);await assert.rejects(()=>f.checkout(req(null)),/selection needs review/);assert.equal(f.creates(),0);assert.equal(f.choices.size,0);
});
test('cross-owner resume cannot access saved selection',async()=>{
 const f=fixture(),id=randomUUID();await f.checkout(req(custom,id));await assert.rejects(()=>f.checkout(req(null,id,{},'fixture-other')),/selection needs review/);assert.equal(f.creates(),1);assert.equal(f.choices.size,1);
});
test('the same request cannot be moved to a different plan',async()=>{
 const f=fixture(),id=randomUUID();await f.checkout(req(custom,id));await assert.rejects(()=>f.checkout(req(custom,id,{plan:'silver',interval:'3 months',price:45})),/selection needs review/);assert.equal(f.creates(),1);
});
test('storage failure or mismatched reservation blocks Stripe before creating a session',async()=>{
 for(const opts of [{storageFailure:true},{corruptReservation:true}]){const f=fixture(opts);await assert.rejects(()=>f.checkout(req()),/selection needs review/);assert.equal(f.creates(),0);}
});
test('uncertain bind does not return a payable link; retry cannot generate another Stripe session',async()=>{
 const f=fixture({bindFailure:true}),id=randomUUID();for(let i=0;i<2;i++)await assert.rejects(()=>f.checkout(req(custom,id)),/selection needs review/);assert.equal(f.creates(),1);
});
test('auth, renewal, malformed credentials, incompatible prices and disabled gates never reach the provider or Stripe',async()=>{
 const f=fixture();for(const r of [req(custom,randomUUID(),{},'wrong'),req(custom,randomUUID(),{},'fixture-unconfirmed'),req(custom,randomUUID(),{purchaseKind:'renewal'}),req({...custom,password:'weak'}),req(custom,randomUUID(),{price:1}),req(custom,randomUUID(),{orderDigest:'forged'})])await assert.rejects(()=>f.checkout(r));
 assert.equal(f.providerReads(),0);assert.equal(f.creates(),0);assert.equal(f.calls.length,0);
 for(const patch of [{KS_PAID_CHOICE_REHEARSAL:'false'},{KS_PAID_CHOICE_ENABLED:'true'},{KS_PUBLIC_CHECKOUT_ENABLED:'false'}]){const g=fixture({env:patch});await assert.rejects(()=>g.checkout(req()),/locked/);assert.equal(g.creates(),0);assert.equal(g.providerReads(),0);}
});
test('verified expired unpaid response never creates a new request or drops the existing choice',async()=>{
 const id=randomUUID(),f=fixture({expired:{request_id:id,checkout_session_id:'cs_live_ExpiredFixture'}});await assert.rejects(()=>f.checkout(req(custom,id)),e=>e.status===409&&e.requestId===id&&e.reference==='cs_live_ExpiredFixture');assert.equal(f.creates(),0);assert.equal(f.choices.size,0);
});
test('settled Stripe payment, immutable intent and exact receipt unlock the saved choice only for fulfillment',async()=>{
 const f=fixture(),id=randomUUID(),r=await f.checkout(req(custom,id));f.settle(r.reference);
 const selected=await f.read(r.reference);assert.deepEqual(selected.choice,custom);assert.equal(selected.ownerId,owner);assert.equal(selected.requestId,id);assert.equal(selected.reference,r.reference);
 assert.deepEqual(await f.read(r.reference),selected);assert.equal(f.creates(),1);
});
test('unpaid session, missing matching receipt and wrong owner cannot unlock a choice',async()=>{
 const f=fixture(),r=await f.checkout(req(custom));await assert.rejects(()=>f.read(r.reference),/handoff_requires_review/);
 f.settle(r.reference,{receipt:false});await assert.rejects(()=>f.read(r.reference),/handoff_requires_review/);
 f.settle(r.reference);await assert.rejects(()=>f.read(r.reference,other),/handoff_requires_review/);
});
test('refunded, disputed or unsettled charges fail closed even with a matching receipt',async()=>{
 for(const alteration of [{refunded:true,amount_refunded:2000},{disputed:true},{captured:false}]){
  const f=fixture(),r=await f.checkout(req(custom));f.settle(r.reference);Object.assign(f.stripeSessions.get(r.reference).payment_intent.latest_charge,alteration);await assert.rejects(()=>f.read(r.reference),/handoff_requires_review/);
 }
});
test('mismatched receipt, renamed purchase intent or corrupted choice cannot be handed to fulfillment',async()=>{
 for(const change of [f=>{[...f.receipts.values()][0].amount_cents=1;},f=>{[...f.intents.values()][0].kind='renewal';},f=>{[...f.choices.values()][0].order_digest='0'.repeat(64);}]){
  const f=fixture(),r=await f.checkout(req(custom));f.settle(r.reference);change(f);await assert.rejects(()=>f.read(r.reference),/handoff_requires_review/);
 }
});
test('generated paid choice stays unmaterialized until a future atomic provisioning reservation',async()=>{
 const f=fixture(),r=await f.checkout(req(generated));f.settle(r.reference);const selected=await f.read(r.reference);assert.deepEqual(selected.choice,generated);assert.equal(Object.hasOwn(selected.choice,'password'),false);assert.equal(f.creates(),1);
});
