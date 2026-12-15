import Stripe from 'stripe';
import {createClient} from '@supabase/supabase-js';
import {checkoutAdmissionEnabled,createCheckoutCandidate} from './ks-checkout-candidate.js';
import {createPublicCheckoutAdmission,publicCheckoutRequested,publicCheckoutEnabled} from './ks-public-checkout-admission.js';
import {ExpiredUnpaidCheckout} from './ks-public-checkout-recovery.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
export function checkoutRouteEnabled(env){return checkoutAdmissionEnabled(env)&&env.KS_LIVE_CHECKOUT_ROUTE_ENABLED==='true';}
// Internal candidate only; not registered as a public API in this release.
export function createVerifiedCheckoutRoute({env={},auth,admin,stripe,now=Date.now,publicProviderFactory}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const reply=(status,value)=>res.status(status).json(value);
  if(!checkoutRouteEnabled(env))return reply(503,{code:'checkout_locked'});
  if(req.method!=='POST')return reply(405,{code:'method_not_allowed'});
  if(!['https://kristalstream.com','https://www.kristalstream.com'].includes(req.headers?.origin))return reply(403,{code:'origin_denied'});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(415,{code:'unsupported_content_type'});
  if(typeof req.headers?.authorization!=='string'||req.headers.authorization.length>8192||!/^Bearer [^\s]+$/.test(req.headers.authorization))return reply(401,{code:'sign_in_required'});
  try{
   if(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||JSON.stringify(req.body).length>4096)return reply(400,{code:'invalid_checkout'});
   if(publicCheckoutRequested(env)&&!publicCheckoutEnabled(env))return reply(503,{code:'checkout_locked'});
   const narrow=publicCheckoutRequested(env)?createPublicCheckoutAdmission({env,admin,stripe,providerFactory:publicProviderFactory,now}):{rpc(name,args){const allowed={ks_reserve_live_checkout_request:'ks_reserve_verified_new_checkout',ks_bind_live_checkout_request:'ks_bind_verified_new_checkout'};if(!Object.hasOwn(allowed,name))throw Error('checkout_rpc_denied');return admin.rpc(allowed[name],args);}};
   const result=await createCheckoutCandidate({env,auth,admin:narrow,stripe,now})(req);
   return reply(200,result);
  }catch(e){if(e instanceof ExpiredUnpaidCheckout)return reply(409,{code:'checkout_expired_unpaid',requestId:e.requestId,reference:e.reference});const status=[400,401,403,405,409].includes(e?.status)?e.status:503;return reply(status,{code:status===400?'invalid_checkout':status===401?'sign_in_required':status===403?'checkout_denied':'checkout_requires_review'});}
 };
}
export default async function handler(req,res){
 const env=process.env;
 res.setHeader('Cache-Control','no-store');
 if(!checkoutRouteEnabled(env))return res.status(503).json({code:'checkout_locked'});
 if(env.VITE_SUPABASE_URL!==target||!env.SUPABASE_SERVICE_ROLE_KEY||!env.VITE_SUPABASE_ANON_KEY||! /^(sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''))return res.status(503).json({code:'checkout_configuration_locked'});
 const options={auth:{persistSession:false,autoRefreshToken:false}};
 const auth=createClient(target,env.VITE_SUPABASE_ANON_KEY,options),admin=createClient(target,env.SUPABASE_SERVICE_ROLE_KEY,options);
 const stripe=new Stripe(env.STRIPE_SECRET_KEY,{timeout:15000,maxNetworkRetries:0});
 return createVerifiedCheckoutRoute({env,auth,admin,stripe})(req,res);
}
