import assert from 'node:assert/strict';
import {createProductionConfirmationSender} from '../_server/ks-live-confirmation-sender.js';
import {createLiveResendTransport} from '../_server/ks-live-resend-transport.js';
const sid='cs_live_EmailFixture',uid='11111111-1111-4111-8111-111111111111',pi='pi_EmailFixture',epoch=1700000000000;
const payload={from:'Kristal Streams <noreply@kristalstream.com>',to:['fixture@example.invalid'],subject:'Your Kristal Streams service is ready',text:'Sign in at https://www.kristalstream.com/dashboard'};
function fixture(){
 const env={VERCEL_ENV:'production',KS_LIVE_EMAIL_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_LIVE_RESEND_API_KEY:'re_fixture_key_only_123456'},session={id:sid,livemode:true,client_reference_id:uid,mode:'payment',status:'complete',payment_status:'paid',currency:'usd',amount_total:2000,amount_subtotal:2000,metadata:{user_id:uid,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:pi,status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_EmailFixture',livemode:true,payment_intent:pi,amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
 const f={env,session,reads:0,calls:[],sends:[],fault:'',record:{status:'prepared',reference:sid,recipient:payload.to[0],firstAttemptAt:new Date(epoch).toISOString(),payload:structuredClone(payload),ownerId:uid,paymentIntentId:pi,amountCents:2000}};
 const transport=createLiveResendTransport({env,fetchImpl:async(url,opts)=>{f.sends.push({url,opts});if(f.fault==='lost_email')throw Error('lost');if(f.fault==='http_rejected')return new Response(JSON.stringify({message:'private_fixture_detail'}),{status:401});return new Response(JSON.stringify({id:'fixture_email_id'}),{status:200});}});
 const payments={async retrieve(){f.reads++;const s=structuredClone(session);if(f.fault==='late_refund'&&f.reads===2)s.payment_intent.latest_charge.refunded=true;return s;}};
 const admin={async rpc(name,args){f.calls.push({name,args});if(name==='ks_prepare_verified_live_confirmation')return {data:f.record};if(f.fault==='lost_receipt')return {error:true};return {data:{status:'sent',reference:sid}};}};
 f.run=(s=sid)=>createProductionConfirmationSender({env,admin,payments,send:transport,now:()=>epoch})(s);return f;
}
let n=0;async function check(name,fn){await fn();n++;console.log('PASS '+name);}
await check('locked sender cannot retrieve payment or send',async()=>{const f=fixture();f.env.KS_LIVE_EMAIL_ENABLED='false';assert.equal((await f.run()).status,'locked');assert.equal(f.reads,0);});
await check('valid completed order uses bound payment and exact fixed recipient',async()=>{const f=fixture();assert.equal((await f.run()).status,'sent');assert.equal(f.reads,2);assert.equal(f.calls[0].name,'ks_prepare_verified_live_confirmation');assert.deepEqual(f.calls[0].args,{p_session:sid,p_owner:uid,p_intent:pi,p_amount:2000,p_tier:'bronze',p_connections:1});assert.equal(f.sends[0].url,'https://api.resend.com/emails');assert.equal(f.sends[0].opts.redirect,'error');assert.equal(f.sends[0].opts.headers['Idempotency-Key'],'ks-live-confirmation/v1/'+sid);assert.deepEqual(JSON.parse(f.sends[0].opts.body),payload);});
for(const [name,patch] of [['refund',c=>c.refunded=true],['dispute',c=>c.disputed=true]])await check(name+' blocks storage and delivery',async()=>{const f=fixture();patch(f.session.payment_intent.latest_charge);assert.notEqual((await f.run()).status,'sent');assert.equal(f.calls.length,0);assert.equal(f.sends.length,0);});
await check('late refund blocks actual transport',async()=>{const f=fixture();f.fault='late_refund';assert.notEqual((await f.run()).status,'sent');assert.equal(f.sends.length,0);});
await check('wrong owner or intent cannot send',async()=>{for(const patch of [{ownerId:'wrong'},{paymentIntentId:'pi_Wrong'},{amountCents:999}]){const f=fixture();Object.assign(f.record,patch);assert.equal((await f.run()).status,'requires_review');assert.equal(f.sends.length,0);}});
await check('no duplicate send after persisted receipt',async()=>{const f=fixture();f.record={status:'sent'};assert.equal((await f.run()).status,'sent');assert.equal(f.sends.length,0);});
for(const fault of ['lost_email','lost_receipt'])await check(fault+' retries only identical email and key',async()=>{const f=fixture();f.fault=fault;assert.equal((await f.run()).status,'retry_notification_only');f.fault='';assert.equal((await f.run()).status,'sent');assert.equal(f.sends[0].opts.body,f.sends[1].opts.body);assert.equal(f.sends[0].opts.headers['Idempotency-Key'],f.sends[1].opts.headers['Idempotency-Key']);});
await check('transport refuses altered sender and disabled config',async()=>{let calls=0;const f=fixture(),send=createLiveResendTransport({env:f.env,fetchImpl:async()=>{calls++;}});await assert.rejects(()=>send({payload:{...payload,from:'other@example.invalid'},idempotencyKey:'ks-live-confirmation/v1/'+sid}));f.env.KS_LIVE_EMAIL_ENABLED='false';await assert.rejects(()=>send({payload,idempotencyKey:'ks-live-confirmation/v1/'+sid}));assert.equal(calls,0);});
await check('production failure diagnostics expose only fixed stage and HTTP status, never payload, key or identity',async()=>{
 const f=fixture(),logs=[],original=console.warn;console.warn=(...args)=>logs.push(args.join(' '));
 try{
  f.fault='http_rejected';assert.equal((await f.run()).status,'retry_notification_only');
  f.reads=0;f.fault='late_refund';assert.equal((await f.run()).status,'retry_notification_only');
  f.fault='lost_receipt';assert.equal((await f.run()).status,'retry_notification_only');
  f.fault='';f.env.KS_LIVE_RESEND_API_KEY='invalid_fixture_secret';assert.equal((await f.run()).status,'retry_notification_only');
 }finally{console.warn=original;}
 assert.deepEqual(logs,['KS confirmation transport http_401','KS confirmation transport retry_notification_only','KS confirmation fresh_payment retry_notification_only','KS confirmation save_acknowledgement retry_notification_only','KS confirmation transport configuration_or_payload','KS confirmation transport retry_notification_only']);
});
console.log('PASS '+n+' production confirmation transport fixture checks; no actual emails sent');

