import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { createLiveWebhookCandidate } from './ks-live-webhook-candidate.js';
import { createLiveBindingReader } from './ks-preview-payment-adapter.js';
import { verifiedCheckoutIntent } from '../../_server/ks-checkout-intent.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
export function createReleaseCore({enabled=false,stripe,admin,signingSecret}={}){
 if(enabled!==true)return createLiveWebhookCandidate();
 const checkedStripe={webhooks:stripe.webhooks,checkout:{sessions:{async retrieve(id,options){
  const session=await stripe.checkout.sessions.retrieve(id,options);
  if(session?.id===id&&session.livemode===true&&session.payment_status==='paid'){
   const intent=await verifiedCheckoutIntent(session,{admin,environment:'production',live:true});
   if(intent.kind!=='new_service'||intent.newServiceAttested!==true||intent.sessionId!==id||intent.receiptOnly!==true)throw Error('unsupported_purchase_binding');
  }
  return session;
 }}}};
 return createLiveWebhookCandidate({enabled:true,stripe:checkedStripe,signingSecret,bindings:createLiveBindingReader(admin),admin});
}
export function releaseEnabled(env=process.env){
 return env.VERCEL_ENV==='production'&&env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED==='true';
}
// Unregistered handler. Existing production routing denies every /api path.
// No checkout creation, notification, provider dispatch or legacy activation.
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
  const core=createReleaseCore({enabled:true,stripe,admin,signingSecret});
  const result=await core({method:req.method,rawBody:Buffer.concat(chunks,size),signature:signatures[0]});
  return reply(result.status,result.body.code);
 }catch{return reply(503,'payment_requires_review');}
}
