import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createLiveWebhookCandidate as create } from '../_server/ks-live-webhook-candidate.js';
const owner='11111111-1111-4111-8111-111111111111';
const binding={sessionId:'cs_live_Fixture123',userId:owner,livemode:true,tier:'bronze',connections:1,cents:2000,days:30,interval:'monthly'};
const session={id:binding.sessionId,livemode:true,client_reference_id:owner,mode:'payment',status:'complete',payment_status:'paid',currency:'usd',amount_total:2000,amount_subtotal:2000,metadata:{user_id:owner,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:'pi_Fixture',status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_Fixture',livemode:true,payment_intent:'pi_Fixture',amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
const event={id:'evt_Fixture',livemode:true,type:'checkout.session.completed',data:{object:{id:session.id,object:'checkout.session',livemode:true}}};
const secret='whsec_OFFLINE_FIXTURE_ONLY',now=1800000000;
const sign=(body,t=now,key=secret)=>`t=${t},v1=${createHmac('sha256',key).update(`${t}.`).update(body).digest('hex')}`;
let passed=0;
function fixture({fresh=session,saved=binding,dbFail=false,retrieveFail=false,enabled=true}={}){
 const count={signature:0,load:0,retrieve:0,rpc:0};const receipts=new Map();
 const stripe={webhooks:{constructEventAsync:async(body,header,key,tolerance)=>{
  // Independent local HMAC test double, NOT the Stripe SDK.
  count.signature++;const m=/^t=(\d+),v1=([0-9a-f]{64})$/.exec(header);if(!m||Math.abs(now-Number(m[1]))>tolerance)throw Error('signature');
  const actual=Buffer.from(m[2],'hex'),expected=Buffer.from(sign(body,Number(m[1]),key).split('v1=')[1],'hex');if(!timingSafeEqual(actual,expected))throw Error('signature');return JSON.parse(body.toString('utf8'));
 }},checkout:{sessions:{retrieve:async(id,opts)=>{count.retrieve++;assert.equal(id,binding.sessionId);assert.deepEqual(opts,{expand:['payment_intent.latest_charge']});if(retrieveFail)throw Error('fixture network failure');return structuredClone(fresh);}}}};
 const bindings={load:async id=>{count.load++;assert.equal(id,binding.sessionId);return saved;}};
 const admin={rpc:async(name,args)=>{count.rpc++;assert.equal(name,'ks_record_paid_checkout');assert.equal(args.p_livemode,true);assert.equal(args.p_user_id,owner);assert.equal(args.p_session_id,binding.sessionId);if(dbFail)return {error:{message:'fixture failure'}};receipts.set(args.p_session_id,args);return {data:{ok:true,payment_recorded:true,test_mode:false,activated:false,provider_activated:false,order_queued:true,receipt_reference:args.p_session_id,account_id:args.p_user_id,order_status:'awaiting_activation'}};}};
 return {count,receipts,handle:create({enabled,stripe,signingSecret:secret,bindings,admin})};
}
const request=(e=event)=>{const rawBody=Buffer.from(JSON.stringify(e));return {method:'POST',rawBody,signature:sign(rawBody)};};
async function test(name,fn){await fn();passed++;console.log('PASS '+name);}
async function check(name,config,edit,status,code,rpc=0,retrieve){await test(name,async()=>{const f=fixture(config);const req=request();edit?.(req);assert.deepEqual(await f.handle(req),{status,body:{code}});assert.equal(f.count.rpc,rpc);if(retrieve!==undefined)assert.equal(f.count.retrieve,retrieve);});}
await check('default disabled (explicit false)',{enabled:false},null,503,'webhook_locked',0,0);
await test('factory default locked',async()=>assert.equal((await create()(request())).status,503));
await check('valid signed event records receipt',{},null,200,'receipt_recorded',1,1);
await check('wrong method',{},r=>r.method='GET',405,'method_not_allowed',0,0);
await check('missing signature',{},r=>r.signature='',400,'invalid_request',0,0);
await check('parsed JSON rejected',{},r=>r.rawBody=event,400,'invalid_request',0,0);
await check('oversized payload rejected',{},r=>r.rawBody=Buffer.alloc(1024*1024+1),400,'invalid_request',0,0);
await check('altered raw bytes rejected',{},r=>r.rawBody=Buffer.concat([r.rawBody,Buffer.from(' ')]),400,'invalid_signature',0,0);
await check('wrong signing secret rejected',{},r=>r.signature=sign(r.rawBody,now,'whsec_wrong'),400,'invalid_signature',0,0);
await check('stale signature rejected',{},r=>r.signature=sign(r.rawBody,now-301),400,'invalid_signature',0,0);
const replaceEvent=(r,e)=>Object.assign(r,request(e));
await check('sandbox event rejected',{},r=>replaceEvent(r,{...event,livemode:false}),400,'invalid_event_environment',0,0);
await check('connected account event rejected',{},r=>replaceEvent(r,{...event,account:'acct_fixture'}),400,'invalid_event_environment',0,0);
await check('unrelated event ignored',{},r=>replaceEvent(r,{...event,type:'charge.succeeded'}),200,'event_ignored',0,0);
await check('invalid session reference',{},r=>replaceEvent(r,{...event,data:{object:{...event.data.object,id:'cs_test_Fixture'}}}),400,'invalid_session_reference',0,0);
await check('missing durable binding',{saved:null},null,503,'binding_requires_review',0,0);
await check('sandbox binding',{saved:{...binding,livemode:false}},null,503,'binding_requires_review',0,0);
await check('fresh Stripe retrieval fails',{retrieveFail:true},null,503,'payment_requires_review',0,1);
await check('fresh session wrong environment',{fresh:{...session,livemode:false}},null,503,'session_requires_review',0,1);
await check('fresh session unpaid waits',{fresh:{...session,payment_status:'unpaid'}},null,200,'awaiting_async_payment',0,1);
await check('async success with fresh paid session',{},r=>replaceEvent(r,{...event,type:'checkout.session.async_payment_succeeded'}),200,'receipt_recorded',1,1);
await check('async success still unpaid fails closed',{fresh:{...session,payment_status:'unpaid'}},r=>replaceEvent(r,{...event,type:'checkout.session.async_payment_succeeded'}),503,'payment_requires_review',0,1);
await check('wrong fresh amount rejected',{fresh:{...session,amount_total:1}},null,503,'payment_requires_review',0,1);
const refunded=structuredClone(session);refunded.payment_intent.latest_charge.refunded=true;
await check('refunded fresh charge rejected',{fresh:refunded},null,503,'payment_requires_review',0,1);
await check('database failure retryable',{dbFail:true},null,503,'payment_requires_review',1,1);
await test('duplicate delivery reaches same mock receipt identity',async()=>{const f=fixture();assert.equal((await f.handle(request())).status,200);assert.equal((await f.handle(request())).status,200);assert.equal(f.count.rpc,2);assert.equal(f.receipts.size,1);});
console.log(`PASS ${passed} webhook fixture tests; no network, real Stripe SDK, database or provider calls.`);
