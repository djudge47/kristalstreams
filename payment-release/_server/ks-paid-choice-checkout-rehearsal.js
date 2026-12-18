// Unregistered checkout rehearsal. Existing production endpoints and gates are
// not modified. The two new RPC names are a fixture contract, not installed SQL.
import {createHash} from 'node:crypto';
import {getPlan,PaymentError} from '../../_server/ks-payment-validation.js';
import {createCheckoutCandidate} from './ks-checkout-candidate.js';
import {createPublicCheckoutAdmission,publicCheckoutEnabled} from './ks-public-checkout-admission.js';
import {parsePaidCredentialChoice,sealPaidCredentialChoice,openPaidCredentialChoice} from './ks-paid-credential-reservation.js';

const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
const session=s=>typeof s==='string'&&/^cs_live_[A-Za-z0-9]+$/.test(s)&&s.length<=200;
const origin='https://kristalstream.com';
const denial=()=>new PaymentError(409,'Checkout credential selection needs review. Retry the same checkout; do not pay again.');
const locked=()=>new PaymentError(503,'Credential selection rehearsal is locked.');

// Derive the digest from the trusted retail catalog, not any client-supplied
// amount, digest, provider package, identity, or credential data.
export function paidChoiceOrderDigest(tier,connections){
 const p=getPlan(tier,connections);
 if(p.tier!==tier||p.connections!==connections)throw denial();
 return createHash('sha256').update(JSON.stringify(['ks-paid-choice-v1','new_service',true,1,origin,'usd',p.tier,p.connections,p.interval,p.days,p.cents])).digest('hex');
}
function binding(args){
 if(!uuid(args.p_user_id)||!uuid(args.p_request_id)||args.p_kind!=='new_service'||args.p_origin!==origin)throw denial();
 return {kind:'new_service',ownerId:args.p_user_id,requestId:args.p_request_id,orderDigest:paidChoiceOrderDigest(args.p_tier,args.p_connections)};
}
function matchRequest(r,c){
 if(!r||r.user_id!==c.ownerId||r.request_id!==c.requestId||r.kind!=='new_service'||r.livemode!==true||r.binding_version!==1||r.return_origin!==origin||r.currency!=='usd'||r.renewal_customer_id!=null||r.renewal_external_id!=null||paidChoiceOrderDigest(r.tier,r.connections)!==c.orderDigest||!(r.checkout_session_id===null||session(r.checkout_session_id)))throw denial();
 const p=getPlan(r.tier,r.connections);
 if(r.duration_days!==p.days||r.amount_cents!==p.cents)throw denial();
 return r;
}
function matchReservation(v,c,id,sessionId){
 if(!v||!uuid(v.choice_id)||v.owner_id!==c.ownerId||v.request_id!==c.requestId||v.order_digest!==c.orderDigest||(id!==undefined&&v.choice_id!==id)||v.checkout_session_id!==sessionId)throw denial();
 return v;
}
const sameChoice=(a,b)=>a.mode===b.mode&&a.displayName===b.displayName&&(a.mode==='generated'||a.username===b.username&&a.password===b.password);

// This facade leaves all provider quote, retailer capacity, expiry and existing
// checkout validation in the existing public admission implementation.
function choiceAdmin({admin,env,proposed}){
 let saved;
 return {async rpc(name,args){
  if(name==='ks_public_checkout_recovery_candidates'||name==='ks_release_expired_public_checkout')return admin.rpc(name,args);
  if(name==='ks_reserve_public_new_checkout'){
   if(saved)throw denial();
   const context=binding(args);
   const envelope=proposed===null?null:sealPaidCredentialChoice(proposed,context,env);
   const result=await admin.rpc('ks_reserve_public_new_checkout_with_choice',{...args,p_order_digest:context.orderDigest,p_choice_envelope:envelope});
   if(result.error||!result.data)throw denial();
   const request=matchRequest(result.data.request,context);
   const reservation=matchReservation(result.data.reservation,context,undefined,request.checkout_session_id);
   const selected=openPaidCredentialChoice(reservation.envelope,context,env);
   // The atomic store returns the immutable winner, including on a race or
   // retry. A changed selection never reaches Stripe or provider execution.
   if(proposed!==null&&!sameChoice(proposed,selected))throw denial();
   saved={context,choiceId:reservation.choice_id};
   return {data:request,error:null};
  }
  if(name==='ks_bind_public_new_checkout'){
   if(!saved||args.p_user_id!==saved.context.ownerId||args.p_request_id!==saved.context.requestId||!session(args.p_session_id))throw denial();
   const result=await admin.rpc('ks_bind_public_new_checkout_with_choice',{...args,p_order_digest:saved.context.orderDigest,p_choice_id:saved.choiceId});
   if(result.error||!result.data)throw denial();
   const request=matchRequest(result.data.request,saved.context);
   matchReservation(result.data.reservation,saved.context,saved.choiceId,args.p_session_id);
   if(request.checkout_session_id!==args.p_session_id)throw denial();
   return {data:{request,intent:result.data.intent},error:null};
  }
  throw denial();
 }};
}

// Only invoke with synthetic adapters in tests. Never expose this as an API.
// An omitted choice is a resume-only request: the atomic store must reject it
// if the authenticated owner/request has no previously saved choice.
export function createPaidChoiceCheckoutRehearsal({env={},auth,admin,stripe,providerFactory,now=Date.now}={}){
 return async function checkout(req){
  if(env.KS_PAID_CHOICE_REHEARSAL!=='fixture-only'||env.KS_PAID_CHOICE_ENABLED==='true'||!publicCheckoutEnabled(env)||typeof providerFactory!=='function')throw locked();
  if(!req?.body||typeof req.body!=='object'||Array.isArray(req.body)||JSON.stringify(req.body).length>4096)throw new PaymentError(400,'Invalid checkout request.');
  const {credentialChoice,...body}=req.body;
  let proposed=null;
  if(Object.hasOwn(req.body,'credentialChoice')){
   const parsed=parsePaidCredentialChoice(credentialChoice);
   if(!parsed.ok)throw new PaymentError(400,'Choose valid streaming credentials.');
   proposed=parsed.choice;
  }
  const privateAdmin=choiceAdmin({admin,env,proposed});
  const admission=createPublicCheckoutAdmission({env,admin:privateAdmin,stripe,providerFactory,now});
  return createCheckoutCandidate({env,auth,admin:admission,stripe,now})({...req,body});
 };
}
