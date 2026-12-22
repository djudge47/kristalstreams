import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { createLiveWebhookCandidate } from './ks-live-webhook-candidate.js';
import { createLiveBindingReader } from './ks-preview-payment-adapter.js';
import { verifiedCheckoutIntent } from '../../_server/ks-checkout-intent.js';
import { createRenewalReceiptHandoff, renewalReceiptEnabled } from './ks-renewal-receipt-handoff.js';
import {automaticProductionEnabled} from './ks-live-worker-contract.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
export function createReleaseCore({enabled=false,stripe,admin,signingSecret,env={}}={}){
 if(enabled!==true)return createLiveWebhookCandidate();
 const allowRenewal=renewalReceiptEnabled(env);
 const checkedStripe={webhooks:stripe.webhooks,checkout:{sessions:{async retrieve(id,options){
  const session=await stripe.checkout.sessions.retrieve(id,options);
  if(session?.id===id&&session.livemode===true&&session.payment_status==='paid'){
   const intent=await verifiedCheckoutIntent(session,{admin,environment:'production',live:true});
   const newService=intent.kind==='new_service'&&intent.newServiceAttested===true;
   const renewal=allowRenewal&&intent.kind==='renewal'&&intent.newServiceAttested===false&&session.metadata.checkout_binding_version==='2';
   if((!newService&&!renewal)||intent.sessionId!==id||intent.receiptOnly!==true)throw Error('unsupported_purchase_binding');
  }
  return session;
 }}}};
 return createLiveWebhookCandidate({enabled:true,stripe:checkedStripe,signingSecret,bindings:createLiveBindingReader(admin,{allowRenewal}),admin,
  ...(allowRenewal?{renewalHandoff:createRenewalReceiptHandoff({env})}:{})});
}
export function releaseEnabled(env=process.env){
 return env.VERCEL_ENV==='production'&&env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED==='true';
}
// A successfully recorded receipt is the only webhook result allowed to wake
// the automatic worker. The durable queue, independent settlement review,
// claim and standing-policy gates remain the authority for any dispatch.
// Receipt-only mode, invalid signatures and unpaid events never wake it.
export async function wakeAfterVerifiedReceipt({env=process.env,result,run=async()=>{
 const {createProductionAutomaticRuntime}=await import('./ks-auto-production-runtime.js');
 return createProductionAutomaticRuntime({env})();
}}={}){
 if(!automaticProductionEnabled(env)||result?.status!==200||result.body?.code!=='receipt_recorded')return {state:'not_triggered'};
 try{
  const response=await run();
  const allowed=['locked','configuration_locked','no_order','completed','requires_review','notification_pending','completion_pending'];
  return {state:allowed.includes(response?.state)?response.state:'requires_review'};
 }catch{return {state:'requires_review'};}
}
// Receipt recording is durable before any worker invocation. An uncertain
// worker result must not change a successful payment receipt into a new charge.

export default async function productionWebhook(req,res){
 const reply=(status,code)=>res.status(status).json({code});
 res.setHeader('Cache-Control','no-store');
 if(!releaseEnabled())return reply(503,'webhook_locked');
 if(req.method!=='POST')return reply(405,'method_not_allowed');
 const url=(process.env.VITE_SUPABASE_URL||'').trim().replace(/\/$/,'');
 const key=(process.env.STRIPE_SECRET_KEY||'').trim(),signingSecret=(process.env.STRIPE_WEBHOOK_SECRET||'').trim(),adminKey=(process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 if(url!==target||! /^(sk|rk)_live_[A-Za-z0-9]+$/.test(key)||! /^whsec_[A-Za-z0-9]+$/.test(signingSecret)||!adminKey)return reply(503,'webhook_configuration_locked');
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return reply(415,'unsupported_content_type');
 const signatures=[];for(let i=0;i<(req.rawHeaders||[]).length;i+=2)if(req.rawHeaders[i].toLowerCase()==='stripe-signature')signatures.push(req.rawHeaders[i+1]);
 if(signatures.length!==1||signatures[0].length>8192)return reply(400,'invalid_request');
 try{
  let size=0;const chunks=[];for await(const chunk of req){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>1048576)return reply(413,'payload_too_large');chunks.push(bytes);}
  const stripe=new Stripe(key,{timeout:10000,maxNetworkRetries:0});
  const admin=createClient(target,adminKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const core=createReleaseCore({enabled:true,stripe,admin,signingSecret,env:process.env});
  const result=await core({method:req.method,rawBody:Buffer.concat(chunks,size),signature:signatures[0]});
  const wake=await wakeAfterVerifiedReceipt({result});
  if(wake.state!=='not_triggered')console.log('Automatic receipt wake: '+wake.state);
  return reply(result.status,result.body.code);
 }catch{return reply(503,'payment_requires_review');}
}

