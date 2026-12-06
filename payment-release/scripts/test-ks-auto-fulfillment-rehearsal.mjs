import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {createLiveWorkerContract,liveReviewDigest} from '../_server/ks-live-worker-contract.js';
const uid='11111111-1111-4111-8111-111111111111',aid='22222222-2222-4222-8222-222222222222',claim='33333333-3333-4333-8333-333333333333',approver='44444444-4444-4444-8444-444444444444',nonce='55555555-5555-4555-8555-555555555555',sid='cs_live_WorkerFixture',pi='pi_WorkerFixture',epoch=1700000000000,key=Buffer.alloc(32,7);
function fixture(fault=''){
 let clock=epoch,attempt,lock=false;const calls={loads:0,begin:0,creates:0,reads:0,verified:0,completed:0,uncertain:0};
 const login={username:'ks_fixture_user',password:'synthetic_fixture_password_only'};
 const r={state:'eligible_for_review',readOnly:true,mayDispatch:false,approvalIssued:false,sessionId:sid,ownerId:uid,paymentIntentId:pi,tier:'bronze',amountCents:2000,resellerId:'123',packageId:'2',packageMonths:1,connections:1,bouquetIds:[13,14],packageFingerprint:'a'.repeat(64),creditCostUnits:'1000000',availableCreditUnits:'10000000'};
 attempt={attemptId:aid,ownerId:uid,claimToken:claim,sessionId:sid,paymentIntentId:pi,state:'reserved',reviewDigest:liveReviewDigest(r),usernameHash:createHash('sha256').update(login.username).digest('hex')};
 const line={id:'987',username:login.username,passwordVerified:true,resellerId:'123',packageId:'2',connections:1,trial:false,enabled:true,adminEnabled:true,bouquetIds:[13,14],expiresAt:new Date(epoch+30*86400000).toISOString()};
 const session={id:sid,livemode:true,client_reference_id:uid,mode:'payment',status:'complete',payment_status:'paid',currency:'usd',amount_total:2000,amount_subtotal:2000,metadata:{user_id:uid,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:pi,status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_WorkerFixture',livemode:true,payment_intent:pi,amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
 const store={async load(){calls.loads++;return structuredClone(attempt);},async openLogin(){return {...login};},async begin(){calls.begin++;if(lock||attempt.state!=='reserved'||fault==='deny_begin')return false;lock=true;attempt.state='dispatching';if(fault==='lost_begin')throw Error('lost');if(fault==='expired_after_begin')clock+=121000;return true;},async verified(a,l,review){calls.verified++;if(fault==='lost_verified')throw Error('lost');attempt.state='provider_verified';attempt.providerLineId=l.id;attempt.providerExpiresAt=l.expiresAt;attempt.savedReview=structuredClone(review);return true;},async markUncertain(){calls.uncertain++;if(attempt.state==='dispatching')attempt.state='reconciliation_required';},async complete(){calls.completed++;if(fault==='completion_failure'&&calls.completed===1)throw Error('local failure');assert.equal(attempt.state,'provider_verified');attempt.state='credentials_ready';lock=false;return true;}};
 const provider={async create(){calls.creates++;if(fault==='lost_create')throw Error('uncertain');return {...line};},async line(){calls.reads++;return {...line};},async account(){return {id:'123',credits:fault==='balance_mismatch'?8:9};}};
 const env={VERCEL_ENV:'preview',KS_LIVE_WORKER_SIMULATION:'true'};
 const run=createLiveWorkerContract({env,store,provider,payments:{async retrieve(){return session;}},review:async()=>r,approvalKey:key,now:()=>clock});
 const token=(patch={})=>{const payload=Buffer.from(JSON.stringify({purpose:'one-new-live-line',attemptId:aid,reviewDigest:attempt.reviewDigest,costUnits:r.creditCostUnits,balanceUnits:r.availableCreditUnits,approverId:approver,nonce,expires:epoch+120000,...patch})).toString('base64url');return payload+'.'+createHmac('sha256',key).update('ks-live-worker-v1\0'+payload).digest('hex');};
 return {r,attempt,session,line,env,calls,token,run:(t=token())=>run({attemptId:aid,ownerId:uid,approvalToken:t}),locked:()=>lock};
}

import {createAutomaticFulfillmentRehearsal} from '../_server/ks-automatic-fulfillment-rehearsal.js';

// Only called by the disposable PostgreSQL runner. Stripe, XUI and the approval
// token are the existing synthetic worker fixtures, not real account credentials.
export async function testAutomaticFulfillment(sql){
 let n=0;
 const check=async(label,fn)=>{await fn();n++;console.log('PASS '+label);};
 const reset=()=>sql("truncate ks_auto_budget_fixture.reservation; insert into ks_auto_budget_fixture.policy values('123',true,1000000,2000000,2000000,2) on conflict(reseller) do update set enabled=true,max_order=1000000,max_daily=2000000,minimum_reserve=2000000,max_daily_orders=2;");
 const state=()=>sql("select state from ks_auto_budget_fixture.reservation where reseller='123';");
 const setup=(fault='',opts={})=>{
  reset();
  const f=fixture(fault),env={...f.env,KS_AUTO_FULFILLMENT_REHEARSAL:'true'},calls={reserve:0,worker:0,outcome:0};
  const readSnapshot=async()=>{
   const policy=JSON.parse(sql("select json_build_object('enabled',enabled,'maxOrderUnits',max_order::text,'maxDailyUnits',max_daily::text,'minimumReserveUnits',minimum_reserve::text,'maxDailyOrders',max_daily_orders) from ks_auto_budget_fixture.policy where reseller='123';"));
   const budget=JSON.parse(sql("select json_build_object('includesUncertain',true,'reservedAndSpentUnits',coalesce(sum(cost),0)::text,'reservedAndSpentOrders',count(*)) from ks_auto_budget_fixture.reservation where reseller='123';"));
   const charge=f.session.payment_intent.latest_charge;
   const payment={livemode:f.session.livemode,settlementVerified:f.session.payment_status==='paid'&&f.session.payment_intent.status==='succeeded'&&charge.paid&&charge.captured,refunded:charge.refunded,disputed:charge.disputed,receiptRecorded:true,orderState:'awaiting_activation',purchaseKind:'new_service',tier:'bronze',connections:1,amountCents:f.session.amount_total,currency:f.session.currency,ownerId:uid,sessionId:sid,paymentIntentId:pi};
   return {policy,budget,attempt:{...f.attempt},review:{...f.r},payment};
  };
  const reserveBudget=async(a)=>{
   calls.reserve++;
   if(opts.lockBeforeReserve)sql("update ks_auto_budget_fixture.policy set enabled=false where reseller='123';");
   // All inputs below are fixed synthetic identifiers or values validated by
   // the fixture. Never use this SQL construction with real customer input.
   assert.equal(a.attemptId,aid);assert.equal(a.ownerId,uid);assert.equal(a.sessionId,sid);assert.equal(a.paymentIntentId,pi);assert.equal(a.resellerId,'123');
   assert.match(a.reviewDigest,/^[a-f0-9]{64}$/);assert.match(a.costUnits,/^[0-9]+$/);assert.match(a.balanceUnits,/^[0-9]+$/);
   const result=sql("select ks_auto_budget_fixture.reserve('"+aid+"','"+sid+"','"+pi+"','"+uid+"','123','"+a.reviewDigest+"',"+a.costUnits+","+a.balanceUnits+",true);");
   if(opts.lostReserveReply)throw Error('fixture lost reply');
   return result;
  };
  const runFixtureWorker=async(a)=>{calls.worker++;assert.equal(a.attemptId,aid);assert.equal(a.ownerId,uid);return f.run();};
  const recordOutcome=async({attemptId,state})=>{calls.outcome++;assert.equal(attemptId,aid);assert(['settled','uncertain'].includes(state));if(opts.lostOutcome)return false;return sql("update ks_auto_budget_fixture.reservation set state='"+state+"',settled_at="+(state==='settled'?'clock_timestamp()':'null')+" where attempt='"+aid+"' and state='reserved' returning 1;")==='1';};
  const run=createAutomaticFulfillmentRehearsal({env,readSnapshot,reserveBudget,runFixtureWorker,recordOutcome});
  return {f,env,calls,run:()=>run({attemptId:aid,ownerId:uid})};
 };
 await check('automatic rehearsal disabled in production',async()=>{const t=setup();t.env.VERCEL_ENV='production';assert.equal((await t.run()).state,'rehearsal_locked');assert.equal(t.calls.reserve,0);assert.equal(t.calls.worker,0);});
 await check('automatic rehearsal disabled by default',async()=>{const t=setup();delete t.env.KS_AUTO_FULFILLMENT_REHEARSAL;assert.equal((await t.run()).state,'rehearsal_locked');assert.equal(t.calls.reserve,0);});
 await check('live provider write flag blocks rehearsal',async()=>{const t=setup();t.env.KS_LIVE_PROVIDER_WRITE_ENABLED='true';assert.equal((await t.run()).state,'rehearsal_locked');assert.equal(t.calls.worker,0);});
 await check('refunded payment blocked before reservation',async()=>{const t=setup();t.f.session.payment_intent.latest_charge.refunded=true;assert.equal((await t.run()).state,'policy_denied');assert.equal(t.calls.reserve,0);});
 await check('changed review digest blocked',async()=>{const t=setup();t.f.r.packageId='99';assert.equal((await t.run()).state,'binding_requires_review');assert.equal(t.calls.reserve,0);});
 await check('database rejects stale policy authorization',async()=>{const t=setup('',{lockBeforeReserve:true});assert.equal((await t.run()).state,'reservation_denied');assert.equal(t.calls.worker,0);assert.equal(state(),'');});
 await check('database reservation precedes actual simulated worker; repeat cannot dispatch',async()=>{const t=setup();assert.equal((await t.run()).state,'fixture_completed');assert.equal(state(),'settled');assert.equal(t.f.calls.creates,1);await t.run();assert.equal(t.f.calls.creates,1);assert.equal(t.calls.worker,1);});
 await check('parallel automatic calls cannot create twice',async()=>{const t=setup();const outcomes=await Promise.all([t.run(),t.run()]);assert.equal(outcomes.filter(x=>x.state==='fixture_completed').length,1);assert.equal(t.f.calls.creates,1);assert.equal(t.calls.worker,1);assert.equal(state(),'settled');});
 await check('lost reservation reply holds budget and never dispatches',async()=>{const t=setup('',{lostReserveReply:true});assert.equal((await t.run()).state,'reservation_requires_review');assert.equal(state(),'reserved');await t.run();assert.equal(t.calls.worker,0);});
 await check('uncertain provider result preserves reservation without retry',async()=>{const t=setup('lost_create');assert.equal((await t.run()).state,'fixture_requires_review');assert.equal(state(),'uncertain');await t.run();assert.equal(t.f.calls.creates,1);});
 await check('lost outcome write never permits second dispatch',async()=>{const t=setup('',{lostOutcome:true});assert.equal((await t.run()).state,'reservation_requires_review');assert.equal(state(),'reserved');await t.run();assert.equal(t.f.calls.creates,1);});
 console.log('PASS '+n+' automatic coordinator and native PostgreSQL integration checks; synthetic worker only.');
}
