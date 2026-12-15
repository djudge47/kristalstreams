import assert from 'node:assert/strict';
import {provesExpiredUnpaid,recoverPublicCheckout,ExpiredUnpaidCheckout} from '../_server/ks-public-checkout-recovery.js';
import {requestVerifiedCheckout} from '../../src/lib/liveCheckoutClient.js';
import {resetExpiredCheckoutAttempt} from '../../src/lib/checkoutAttempt.ts';
const now=Date.now(),expires=Math.floor(now/1000)-120;
const row={user_id:'11111111-1111-4111-8111-111111111111',request_id:'22222222-2222-4222-8222-222222222222',checkout_session_id:'cs_live_Fixture',tier:'bronze',connections:1,duration_days:30,amount_cents:2000,customer_email:'fixture@example.invalid',created_epoch:expires-3600,expires_epoch:expires};
const session={object:'checkout.session',id:row.checkout_session_id,livemode:true,status:'expired',payment_status:'unpaid',mode:'payment',payment_intent:null,subscription:null,after_expiration:null,recovered_from:null,payment_link:null,invoice:null,expires_at:expires,client_reference_id:row.user_id,customer_email:row.customer_email,currency:'usd',amount_subtotal:2000,amount_total:2000,metadata:{user_id:row.user_id,checkout_request_id:row.request_id,purchase_kind:'new_service',checkout_binding_version:'1',plan:'bronze',interval:'monthly',price:'20',connections:'1',duration_days:'30'}};
let n=0;const check=async(name,fn)=>{await fn();n++;console.log('PASS '+name);};
await check('exact terminal unpaid session is eligible',()=>assert.equal(provesExpiredUnpaid(row,session,now),true));
for(const patch of [{status:'open'},{status:'complete'},{payment_status:'paid'},{payment_status:'no_payment_required'},{payment_intent:'pi_uncertain'},{payment_intent:undefined},{livemode:false},{id:'cs_live_Other'},{client_reference_id:'other'},{customer_email:'other'},{amount_total:2001},{expires_at:expires+1},{after_expiration:{recovery:{enabled:true}}},{recovered_from:'cs_live_Other'},{subscription:'sub_X'},{payment_link:'plink_X'},{invoice:'in_X'},{metadata:{...session.metadata,checkout_request_id:'other'}},{metadata:{...session.metadata,purchase_kind:'renewal'}}])
 await check('uncertain or mismatched evidence rejected: '+Object.keys(patch)[0],()=>assert.equal(provesExpiredUnpaid(row,{...session,...patch},now),false));
function fixture({candidate=row,stripeSession=session,released=null,fail=false}={}){
 const calls=[];
 const admin={async rpc(name,args){calls.push(name);if(name==='ks_public_checkout_recovery_candidates')return {data:{candidates:candidate?[candidate]:[],released}};return fail?{error:{}}:{data:{request_id:args.p_request_id,checkout_session_id:args.p_session_id}};}};
 const stripe={checkout:{sessions:{async retrieve(id){calls.push('retrieve');assert.equal(id,row.checkout_session_id);return stripeSession;},create(){throw Error('no create');}}}};
 return {calls,run:()=>recoverPublicCheckout({admin,stripe,userId:row.user_id,requestId:row.request_id,now:()=>now})};
}
await check('exact release stops checkout for explicit retry',async()=>{const f=fixture();await assert.rejects(f.run,e=>e instanceof ExpiredUnpaidCheckout&&e.requestId===row.request_id&&e.reference===row.checkout_session_id);assert.deepEqual(f.calls,['ks_public_checkout_recovery_candidates','retrieve','ks_release_expired_public_checkout']);});
await check('paid or uncertain checkout never reaches release',async()=>{const f=fixture({stripeSession:{...session,payment_status:'paid'}});await f.run();assert.deepEqual(f.calls,['ks_public_checkout_recovery_candidates','retrieve']);});
await check('read of already released request is idempotent without Stripe',async()=>{const f=fixture({released:{request_id:row.request_id,checkout_session_id:row.checkout_session_id}});await assert.rejects(f.run,ExpiredUnpaidCheckout);assert.deepEqual(f.calls,['ks_public_checkout_recovery_candidates']);});
await check('failed database release never permits retry',async()=>{const f=fixture({fail:true});await assert.rejects(f.run,/unavailable/);});
const other='33333333-3333-4333-8333-333333333333';
await check('another owners expired checkout only frees capacity; no other reference exposed',async()=>{const f=fixture({candidate:{...row,user_id:other},stripeSession:{...session,client_reference_id:other,metadata:{...session.metadata,user_id:other}}});await f.run();assert.equal(f.calls.at(-1),'ks_release_expired_public_checkout');});
function browser({result,changed=false,reference=row.checkout_session_id}={}){
 const key='ks-checkout-live-v1:fixture',map=new Map([[key,JSON.stringify({requestId:row.request_id,reference})]]);
 let reads=0,fetches=0,redirects=0;
 const storage={getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k),setItem:(k,v)=>map.set(k,v)};
 const run=()=>requestVerifiedCheckout({enabled:true,confirmed:true,order:{plan:'bronze',connections:1,interval:'monthly',price:20},
  auth:{async getSession(){reads++;return {data:{session:{access_token:changed&&reads>1?'different':'fixture',user:{id:row.user_id}}}};}},
  storage,attemptKey:()=>key,getAttempt:()=>JSON.parse(storage.getItem(key)),saveReference:()=>{throw Error('unexpected save')},resetExpiredAttempt:resetExpiredCheckoutAttempt,
  fetchImpl:async()=>{fetches++;return {ok:false,status:409,json:async()=>result};},assign:()=>{redirects++;}});
 return {run,retained:()=>map.has(key),counts:()=>[fetches,redirects]};
}
const exact={code:'checkout_expired_unpaid',requestId:row.request_id,reference:row.checkout_session_id};
await check('exact confirmation clears only stored attempt and never auto-retries',async()=>{const f=browser({result:exact});await assert.rejects(f.run,/click Continue again/);assert.equal(f.retained(),false);assert.deepEqual(f.counts(),[1,0]);});
for(const opts of [{result:{...exact,requestId:other}},{result:{...exact,reference:'cs_live_Wrong'}},{result:{...exact,code:'checkout_requires_review'}},{result:exact,changed:true}])
 await check('ambiguous or changed browser state retains the attempt',async()=>{const f=browser(opts);await assert.rejects(f.run);assert.equal(f.retained(),true);assert.deepEqual(f.counts(),[1,0]);});
console.log('PASS '+n+' checkout recovery checks; no external network, payment or credit use.');
