import Stripe from 'stripe';
import {paidChoiceProductionEnabled,paidChoiceAdmissionEnabled,verifyPaidChoiceAdmissionReady} from './ks-paid-choice-production-gates.js';
import {createProductionPaidChoiceCheckoutRoute} from './ks-paid-choice-checkout-route-rehearsal.js';
import pg from 'pg';
import {createClient} from '@supabase/supabase-js';
import {checkoutRouteEnabled,createVerifiedCheckoutRoute} from './ks-verified-checkout-route.js';
import {paymentStatusEnabled,createLivePaymentStatus} from './ks-live-payment-status.js';
import {liveCredentialEnabled,createVerifiedLiveCredentialReader,createProductionPaidChoiceCredentialReader} from './ks-verified-live-credential.js';
import {liveExecutionEnabled} from './ks-live-worker-contract.js';
import {runLiveOperatorRequest,withLiveOperatorWorker} from './ks-live-operator-gateway.js';
import {createProductionConfirmationSender,liveEmailEnabled} from './ks-live-confirmation-sender.js';
import {createLiveResendTransport} from './ks-live-resend-transport.js';
import productionWebhook from './ks-production-webhook.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const sid=s=>typeof s==='string'&&s.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(s);
export function runtimeEnabled(env){return env.VERCEL_ENV==='production'&&env.KS_LIVE_RUNTIME_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false';}
export function routeEnabled(route,env){
 if(!runtimeEnabled(env))return false;
 switch(route){
 case 'webhook':return env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED==='true'&&env.KS_LIVE_RECEIPT_ONLY_ENABLED==='true';
 case 'checkout':return checkoutRouteEnabled(env)&&env.KS_LIVE_CUSTOMER_ADMISSION_ENABLED==='true';
 case 'status':return paymentStatusEnabled(env);
 case 'credential':return liveCredentialEnabled(env);
 case 'operator':return liveExecutionEnabled(env)&&env.KS_LIVE_OPERATOR_ROUTE_ENABLED==='true';
 default:return false;
 }
}
const locked=(route,res)=>{res.setHeader('Cache-Control',route==='credential'?'private, no-store, max-age=0':'no-store');return route==='credential'?res.status(404).json({error:'Streaming login unavailable.'}):res.status(503).json({code:({webhook:'webhook_locked',checkout:'checkout_locked',status:'status_locked',operator:'operator_locked'})[route]||'runtime_locked'});};
export function runtimeDependencies(env){
 if(env.VITE_SUPABASE_URL!==target||!env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY||! /^(sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''))throw Error('runtime_configuration_locked');
 const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
 return {auth:createClient(target,env.VITE_SUPABASE_ANON_KEY,options),admin:createClient(target,env.SUPABASE_SERVICE_ROLE_KEY,options),stripe:new Stripe(env.STRIPE_SECRET_KEY,{timeout:15000,maxNetworkRetries:0})};
}
// Direct connection; no pool reuse, no default credential fallback.
export async function connectWorker(options){
 const c=new pg.Client(options);
 try{await c.connect();return c;}catch{await c.end().catch(()=>{});throw Error('worker_connection_failed');}
}
const opFields={reserve:'ownerId,sessionId',inspect:'attemptId,ownerId',approve:'attemptId,balanceUnits,confirmation,costUnits,ownerId,reviewDigest',execute:'approvalToken,attemptId,ownerId',notify:'sessionId'};
export function validOperatorRequest(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='args,operation'||!Object.hasOwn(opFields,body.operation))return false;
 const a=body.args;if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).sort().join(',')!==opFields[body.operation])return false;
 if(Object.hasOwn(a,'ownerId')&&!uuid(a.ownerId)||Object.hasOwn(a,'attemptId')&&!uuid(a.attemptId)||Object.hasOwn(a,'sessionId')&&!sid(a.sessionId))return false;
 if(body.operation==='approve'&&(!/^[a-f0-9]{64}$/.test(a.reviewDigest||'')||! /^[1-9][0-9]{0,12}$/.test(a.costUnits||'')||! /^[1-9][0-9]{0,12}$/.test(a.balanceUnits||'')||a.confirmation!=='SPEND '+a.costUnits+' MICRO CREDITS'))return false;
 if(body.operation==='execute'&&(typeof a.approvalToken!=='string'||a.approvalToken.length>2048||! /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(a.approvalToken)))return false;
 return true;
}
export function createOperatorRoute({env,admin,stripe,connect=connectWorker,run=runLiveOperatorRequest,withWorker=withLiveOperatorWorker}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Authorization');
  const reply=(s,v)=>res.status(s).json(v);
  if(!routeEnabled('operator',env))return reply(503,{code:'operator_locked'});
  if(req.method!=='POST')return reply(405,{code:'method_not_allowed'});
  if(!['https://kristalstream.com','https://www.kristalstream.com'].includes(req.headers?.origin)||!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(403,{code:'operator_denied'});
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&/^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1];if(!token)return reply(401,{code:'operator_denied'});
  if(!validOperatorRequest(req.body))return reply(400,{code:'invalid_operator_request'});
  try{
   const {operation,args}=req.body;
   if(operation==='notify'){
    if(!liveEmailEnabled(env))return reply(503,{code:'notification_locked'});
    // Separate notification attempt, no re-execution of account creation.
    const result=await withWorker({env,admin,token,connect},async workerClient=>createProductionConfirmationSender({env,admin:workerClient,payments:{retrieve:(...a)=>stripe.checkout.sessions.retrieve(...a)},send:createLiveResendTransport({env})})(args.sessionId));
    return reply(200,{status:result.status});
   }
   const result=await run({env,admin,accessToken:token,connect,operation,args});
   // Whitelist output fields, never return claim tokens, encrypted logins or provider responses.
   if(operation==='reserve')return reply(200,{attemptId:result.attemptId,ownerId:result.ownerId});
   if(operation==='inspect')return reply(200,{attemptId:result.attemptId,ownerId:result.ownerId,reviewDigest:result.reviewDigest,costUnits:result.costUnits,balanceUnits:result.balanceUnits,confirmation:result.confirmation,mayDispatch:false});
   if(operation==='approve')return reply(200,{approvalToken:result.approvalToken,expiresAt:result.expiresAt,mayDispatch:false});
   return reply(200,{state:result.state,replayed:result.replayed===true});
  }catch{return reply(503,{code:'operator_requires_review'});}
 };
}
// Fail closed before creating clients or inspecting request. Production master
// switch is independent of the per-route switches and database execution grants.
export function createRuntimeHandler(route,{env=process.env,dependencies=runtimeDependencies,webhook=productionWebhook,connect=connectWorker,paidChoiceReady,publicProviderFactory}={}){
 return async(req,res)=>{
  if(!routeEnabled(route,env))return locked(route,res);
  if(route==='webhook')return webhook(req,res);
  try{
   // The existing function hosts the explicit choice admission branch to avoid
   // adding another serverless function. The request marker cannot select a
   // fulfillment version; only immutable DB binding can do that.
   const requested=route==='checkout'&&req.headers?.['x-ks-paid-choice']!==undefined;
   if(requested&&(req.headers['x-ks-paid-choice']!=='1'||!paidChoiceAdmissionEnabled(env)))return locked(route,res);
   if(route==='checkout'&&!requested&&(env.KS_PAID_CHOICE_ENABLED==='true'||env.KS_PAID_CHOICE_CHECKOUT_ENABLED==='true'||Object.hasOwn(req.body||{},'credentialChoice')))return locked(route,res);
   if(route==='credential'&&env.KS_PAID_CHOICE_ENABLED==='true'&&!paidChoiceProductionEnabled(env))return locked(route,res);
   const deps={env,...dependencies(env)};
   const providerFactory=publicProviderFactory|| (async e=>{const {createLiveProviderReadAdapter}=await import('./ks-live-provider-read.js');return createLiveProviderReadAdapter({env:{...e,KS_LIVE_PROVIDER_WRITE_ENABLED:'false'}});});
   const handler=route==='checkout'?(requested?createProductionPaidChoiceCheckoutRoute({...deps,providerFactory,ready:paidChoiceReady||(()=>verifyPaidChoiceAdmissionReady(env,connect))}):createVerifiedCheckoutRoute({...deps,...(publicProviderFactory?{publicProviderFactory}:{})})):route==='status'?createLivePaymentStatus(deps):route==='credential'?(paidChoiceProductionEnabled(env)?createProductionPaidChoiceCredentialReader(deps):createVerifiedLiveCredentialReader(deps)):createOperatorRoute(deps);
   return await handler(req,res);
  }catch{return locked(route,res);}
 };
}

