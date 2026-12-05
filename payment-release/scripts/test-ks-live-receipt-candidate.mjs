import assert from 'node:assert/strict';
import { recordVerifiedLiveReceipt as record } from '../_server/ks-live-receipt-candidate.js';
const owner='11111111-1111-4111-8111-111111111111';
const binding={sessionId:'cs_live_Fixture123',userId:owner,livemode:true,tier:'bronze',connections:1,cents:2000,days:30,interval:'monthly'};
const session={id:binding.sessionId,livemode:true,client_reference_id:owner,mode:'payment',status:'complete',payment_status:'paid',currency:'usd',amount_total:2000,amount_subtotal:2000,metadata:{user_id:owner,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:'pi_Fixture',status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_Fixture',livemode:true,payment_intent:'pi_Fixture',amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
const expected={ok:true,payment_recorded:true,test_mode:false,activated:false,provider_activated:false,order_queued:true,receipt_reference:binding.sessionId,account_id:owner,order_status:'awaiting_activation'};
let calls=0, passed=0;
const admin={rpc:async(name,args)=>{calls++;assert.equal(name,'ks_record_paid_checkout');assert.deepEqual(args,{p_session_id:binding.sessionId,p_payment_intent_id:'pi_Fixture',p_user_id:owner,p_livemode:true,p_tier:'bronze',p_connections:1,p_duration_days:30,p_amount_cents:2000,p_currency:'usd'});return {data:expected,error:null};}};
assert.deepEqual(await record({session,binding,admin}),{paymentRecorded:true,orderStatus:'awaiting_activation',activationPerformed:false});passed++;console.log('PASS valid settled live receipt -> queue only (mock)');
for(const [name,edit] of Object.entries({
 'sandbox session':s=>s.livemode=false,
 'unpaid session':s=>s.payment_status='unpaid',
 'wrong customer':s=>s.metadata.user_id='22222222-2222-4222-8222-222222222222',
 'wrong checkout owner reference':s=>s.client_reference_id='other',
 'wrong total':s=>s.amount_total=1,
 'wrong currency':s=>s.currency='eur',
 'unsettled payment':s=>s.payment_intent.status='processing',
 'missing expanded intent':s=>s.payment_intent='pi_Fixture',
 'uncaptured charge':s=>s.payment_intent.latest_charge.captured=false,
 'refunded charge':s=>s.payment_intent.latest_charge.refunded=true,
 'partially refunded charge':s=>s.payment_intent.latest_charge.amount_refunded=1,
 'disputed charge':s=>s.payment_intent.latest_charge.disputed=true,
 'wrong intent binding':s=>s.payment_intent.latest_charge.payment_intent='pi_Other',
 'wrong session':s=>s.id='cs_live_Other',
})){const s=structuredClone(session);edit(s);await assert.rejects(record({session:s,binding,admin}));assert.equal(calls,1);passed++;console.log('PASS reject '+name+' before RPC');}
await assert.rejects(record({session,binding:{...binding,cents:1},admin}));assert.equal(calls,1);passed++;console.log('PASS reject mismatched saved price before RPC');
await assert.rejects(record({session,binding,admin:{rpc:async()=>({data:{...expected,provider_activated:true}})}}));passed++;console.log('PASS reject unexpected activation response');
await assert.rejects(record({session,binding,admin:{rpc:async()=>({error:{message:'fixture error'}})}}));passed++;console.log('PASS database failure requires review');
console.log(`PASS ${passed} offline tests. No network clients or actual payments used.`);
