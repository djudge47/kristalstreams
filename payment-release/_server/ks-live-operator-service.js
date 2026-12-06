import Stripe from 'stripe';
import {createHmac,randomUUID} from 'node:crypto';
import {createProductionLiveWorker,liveExecutionEnabled,liveReviewDigest} from './ks-live-worker-contract.js';
import {createProductionExecutionStore} from './ks-live-execution-store.js';
import {createLiveProviderExecution} from './ks-live-provider-execution.js';
import {createLiveProvisioningReview} from './ks-live-provisioning-review.js';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
function approvalKey(env){
 const s=env.KS_LIVE_APPROVAL_KEY;
 if(typeof s!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(s)||s===env.KS_LIVE_LOGIN_ENCRYPTION_KEY||s===env.KS_LOGIN_ENCRYPTION_KEY)throw Error('separate_live_approval_key_required');
 const b=Buffer.from(s,'base64');if(b.length!==32||b.toString('base64')!==s)throw Error('separate_live_approval_key_required');return b;
}
// No registered routes. Operator identity is resolved from a verified Supabase token;
// the configured UUID is server-owned. Never trust user metadata or a client-supplied approver.
export function createLiveOperatorService({env={},auth,store,review,provider,payments,now=Date.now}={}){
 if(!liveExecutionEnabled(env)||!uuid(env.KS_LIVE_OPERATOR_ID))throw Error('live_operator_locked');
 const key=approvalKey(env);
 const operator=async token=>{
  if(!liveExecutionEnabled(env)||typeof token!=='string'||!token||/\s/.test(token))throw Error('live_operator_required');
  const {data,error}=await auth.getUser(token),u=data?.user;
  if(error||u?.id!==env.KS_LIVE_OPERATOR_ID||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at)))throw Error('live_operator_required');
  return u.id;
 };
 const run=createProductionLiveWorker({env,store,provider,payments,review,approvalKey:key,now});
 return {
  async reserve({accessToken,sessionId,ownerId}={}){await operator(accessToken);return store.reserve(await review({sessionId,ownerId}));},
  async inspect({accessToken,attemptId,ownerId}={}){
   await operator(accessToken);const a=await store.load(attemptId,ownerId);
   if(!a||a.state!=='reserved')throw Error('live_attempt_unavailable');
   const r=await review({sessionId:a.sessionId,ownerId});
   if(liveReviewDigest(r)!==a.reviewDigest)throw Error('live_review_changed');
   return {attemptId,ownerId,reviewDigest:a.reviewDigest,costUnits:r.creditCostUnits,balanceUnits:r.availableCreditUnits,confirmation:'SPEND '+r.creditCostUnits+' MICRO CREDITS',mayDispatch:false};
  },
  async approve({accessToken,attemptId,ownerId,reviewDigest,costUnits,balanceUnits,confirmation}={}){
   const approverId=await operator(accessToken);const a=await store.load(attemptId,ownerId);
   if(!a||a.state!=='reserved')throw Error('live_attempt_unavailable');
   const r=await review({sessionId:a.sessionId,ownerId});
   if(liveReviewDigest(r)!==a.reviewDigest||reviewDigest!==a.reviewDigest||costUnits!==r.creditCostUnits||balanceUnits!==r.availableCreditUnits||confirmation!=='SPEND '+r.creditCostUnits+' MICRO CREDITS')throw Error('explicit_live_approval_required');
   const expires=now()+120000;
   const payload=Buffer.from(JSON.stringify({purpose:'one-new-live-line',attemptId,reviewDigest,costUnits,balanceUnits,approverId,nonce:randomUUID(),expires})).toString('base64url');
   return {approvalToken:payload+'.'+createHmac('sha256',key).update('ks-live-worker-v1\0'+payload).digest('hex'),expiresAt:new Date(expires).toISOString(),mayDispatch:false};
  },
  async execute({accessToken,attemptId,ownerId,approvalToken}={}){const approverId=await operator(accessToken);return run({attemptId,ownerId,approvalToken,approverId});}
 };
}
// Composition only. The dedicated RPC client is not provisioned or granted yet.
export function createInternalLiveExecution({env=process.env,admin,workerClient}={}){
 if(!liveExecutionEnabled(env)||!workerClient||workerClient===admin||! /^[sr]k_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''))throw Error('live_execution_locked');
 const stripe=new Stripe(env.STRIPE_SECRET_KEY,{apiVersion:'2026-08-26.dahlia',timeout:15000,maxNetworkRetries:0});
 const payments={retrieve:(id,options)=>stripe.checkout.sessions.retrieve(id,options)};
 const provider=createLiveProviderExecution({env});
 return createLiveOperatorService({env,auth:admin.auth,store:createProductionExecutionStore({env,client:workerClient}),provider,payments,review:createLiveProvisioningReview({admin,payments,provider})});
}
