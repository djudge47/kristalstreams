import {createHash,randomUUID} from 'node:crypto';
import {liveReviewDigest,liveExecutionEnabled} from './ks-live-worker-contract.js';
import {generateStreamingLogin,sealStreamingLogin,openStreamingLogin} from './ks-live-login-envelope.js';
const sha=s=>createHash('sha256').update(s).digest('hex');
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const positive=s=>typeof s==='string'&&/^[1-9][0-9]{0,14}$/.test(s);
const money=s=>typeof s==='string'&&/^[1-9][0-9]{0,12}$/.test(s)&&BigInt(s)<=1000000000000n;
const ctx=a=>({environment:'production',ownerId:a.ownerId,attemptId:a.attemptId,sessionId:a.sessionId});
// Separate live encryption material. No fallback to the Preview key.
function keyEnv(env){
 if(typeof env.KS_LIVE_LOGIN_ENCRYPTION_KEY!=='string'||!env.KS_LIVE_LOGIN_KEY_ID||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LOGIN_ENCRYPTION_KEY)throw Error('separate_live_login_key_required');
 return {KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID};
}
function validReview(r){
 return r?.state==='eligible_for_review'&&r.readOnly===true&&r.mayDispatch===false&&r.approvalIssued===false&&uuid(r.ownerId)&&/^cs_live_[A-Za-z0-9]+$/.test(r.sessionId||'')&&r.sessionId.length<=200&&/^pi_[A-Za-z0-9]+$/.test(r.paymentIntentId||'')&&positive(r.resellerId)&&positive(r.packageId)&&['bronze','silver','gold','platinum'].includes(r.tier)&&Number.isSafeInteger(r.amountCents)&&r.amountCents>0&&[1,3,6,12].includes(r.packageMonths)&&Number.isInteger(r.connections)&&r.connections>=1&&r.connections<=5&&Array.isArray(r.bouquetIds)&&r.bouquetIds.length>0&&r.bouquetIds.length<=2000&&r.bouquetIds.every(x=>Number.isInteger(x)&&x>0&&x<=2147483647)&&new Set(r.bouquetIds).size===r.bouquetIds.length&&/^[a-f0-9]{64}$/.test(r.packageFingerprint||'')&&money(r.creditCostUnits)&&money(r.availableCreditUnits)&&BigInt(r.availableCreditUnits)>=BigInt(r.creditCostUnits);
}
// Simulation only. The injected RPC client must be a fixture; no route or role grant.
function storeCore({env,client,enabled}){
 if(!enabled())throw Error('live_store_locked');
 const keys=keyEnv(env);
 const rpc=async(name,args)=>{if(!enabled())throw Error('live_store_locked');const result=await client.rpc(name,args);if(result.error)throw Error('live_storage_unavailable');return result.data;};
 const claim=a=>({p_attempt:a.attemptId,p_claim:a.claimToken,p_owner:a.ownerId});
 const validAttempt=a=>uuid(a?.attemptId)&&uuid(a.ownerId)&&uuid(a.claimToken)&&typeof a.reviewDigest==='string'&&a.reviewDigest===liveReviewDigest(a.savedReview)&&a.savedReview.ownerId===a.ownerId&&a.savedReview.sessionId===a.sessionId&&a.savedReview.paymentIntentId===a.paymentIntentId;
 return {
  async reserve(r){
   if(!validReview(r))throw Error('invalid_live_review');
   const a={attemptId:randomUUID(),ownerId:r.ownerId,sessionId:r.sessionId};
   const login=generateStreamingLogin(),envelope=sealStreamingLogin(login,ctx(a),keys);
   const result=await rpc('ks_reserve_live_provisioning',{p_attempt:a.attemptId,p_owner:a.ownerId,p_session:a.sessionId,p_intent:r.paymentIntentId,p_digest:liveReviewDigest(r),p_reseller:r.resellerId,p_package:r.packageId,p_months:r.packageMonths,p_connections:r.connections,p_cost:r.creditCostUnits,p_bouquets:r.bouquetIds,p_fingerprint:r.packageFingerprint,p_envelope:envelope,p_username_hash:sha(login.username)});
   if(result!==true)throw Error('live_reservation_not_confirmed');
   return {attemptId:a.attemptId,ownerId:a.ownerId};
  },
  async load(attemptId,ownerId){
   if(!uuid(attemptId)||!uuid(ownerId))throw Error('invalid_live_attempt');
   const a=await rpc('ks_load_live_provisioning',{p_attempt:attemptId,p_owner:ownerId});
   if(a===null)return null;
   if(a?.attemptId!==attemptId||a.ownerId!==ownerId||!a.savedReview||!validAttempt(a))throw Error('live_attempt_binding_changed');
   return a;
  },
  async openLogin(a){
   if(!validAttempt(a))throw Error('live_attempt_binding_changed');
   const login=openStreamingLogin(a.envelope,ctx(a),keys);
   if(sha(login.username)!==a.usernameHash)throw Error('live_login_binding_changed');
   return login;
  },
  async begin(a,g,r){
   if(!validAttempt(a)||!validReview(r)||liveReviewDigest(r)!==a.reviewDigest||g.reviewDigest!==a.reviewDigest||g.attemptId!==a.attemptId||g.costUnits!==r.creditCostUnits||g.balanceUnits!==r.availableCreditUnits||!uuid(g.approverId)||!Number.isSafeInteger(g.expires)||!/^[a-f0-9]{64}$/.test(g.approvalHash||''))throw Error('live_approval_binding_changed');
   return (await rpc('ks_begin_live_provisioning',{...claim(a),p_digest:a.reviewDigest,p_approver:g.approverId,p_approval_hash:g.approvalHash,p_expires_at:new Date(g.expires).toISOString(),p_cost:g.costUnits,p_balance:g.balanceUnits}))===true;
  },
  async verified(a,line,r){
   if(!validAttempt(a)||liveReviewDigest(r)!==a.reviewDigest||line.resellerId!==r.resellerId||line.packageId!==r.packageId||line.connections!==r.connections||JSON.stringify(line.bouquetIds)!==JSON.stringify(r.bouquetIds)||line.passwordVerified!==true||!positive(line.id)||!Number.isFinite(Date.parse(line.expiresAt)))throw Error('provider_binding_changed');
   return (await rpc('ks_verify_live_provisioning',{...claim(a),p_line:line.id,p_reseller:line.resellerId,p_package:line.packageId,p_connections:line.connections,p_bouquets:line.bouquetIds,p_expires:line.expiresAt}))===true;
  },
  async markUncertain(a){if(!validAttempt(a))throw Error('live_attempt_binding_changed');return (await rpc('ks_uncertain_live_provisioning',claim(a)))===true;},
  async complete(a,username){if(!validAttempt(a)||sha(username)!==a.usernameHash)throw Error('live_login_binding_changed');const r=await rpc('ks_commit_live_paid_setup',{p_attempt_id:a.attemptId,p_claim_token:a.claimToken,p_username:username,...(env.VERCEL_ENV==='production'?{p_owner:a.ownerId}:{})});return r?.ok===true&&r.state==='credentials_ready';}
 };
}

export function createLiveExecutionStore({env={},client}={}){return storeCore({env,client,enabled:()=>env.VERCEL_ENV==='preview'&&env.KS_LIVE_STORE_SIMULATION==='true'});}
export function createProductionExecutionStore({env={},client}={}){return storeCore({env,client,enabled:()=>liveExecutionEnabled(env)});}
