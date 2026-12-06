// Rehearsal-only composition candidate. No real runtime, cron registration,
// network connection or production credential fallback is implemented here.
import {createHmac,randomUUID} from 'node:crypto';
import {createAutomaticWorkerCandidate,createProductionAutomaticWorker,automaticProductionEnabled,liveReviewDigest,liveExecutionEnabled} from './ks-live-worker-contract.js';
import {evaluateAutomaticApproval} from './ks-automatic-approval-policy.js';
import {evaluateMultiPackageApproval} from './ks-multi-package-approval-candidate.js';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export const autoCandidateEnabled=env=>env.KS_AUTO_EXECUTION_CANDIDATE==='fixture'&&env.KS_AUTO_SCHEDULE_CANDIDATE==='fixture'&&liveExecutionEnabled(env);
function scheduledCore({env={},claimNext,makeScope,readPolicy,review,payments,notify,approvalKey,now=Date.now}={},production=false){
 const enabled=()=>production?automaticProductionEnabled(env):autoCandidateEnabled(env);
 return async function tick(){
  if(!enabled())return {state:'locked'};
  if(!Buffer.isBuffer(approvalKey)||approvalKey.length!==32)return {state:'configuration_locked'};
  let claim,scope;
  try{
   claim=await claimNext();
   if(['locked','no_order'].includes(claim?.state))return {state:claim.state};
   if(claim?.state!=='claimed_no_dispatch'||claim.mayDispatch!==false||!uuid(claim.claimId)||!uuid(claim.ownerId)||!/^cs_live_[A-Za-z0-9]+$/.test(claim.sessionId||'')||!/^pi_[A-Za-z0-9]+$/.test(claim.paymentIntentId||''))return {state:'requires_review'};
   if(!enabled())return {state:'requires_review'};
   const r=await review({sessionId:claim.sessionId,ownerId:claim.ownerId});
   if(r.paymentIntentId!==claim.paymentIntentId||r.ownerId!==claim.ownerId||r.sessionId!==claim.sessionId)return {state:'requires_review'};
   const p=await readPolicy(r);
   // review() independently checks Stripe settlement, receipt and confirmed
   // customer. A real runtime must use that exact trusted implementation.
   const payment={livemode:true,settlementVerified:true,refunded:false,disputed:false,receiptRecorded:true,orderState:'awaiting_activation',purchaseKind:'new_service',tier:r.tier,connections:r.connections,amountCents:r.amountCents,currency:'usd',ownerId:r.ownerId,sessionId:r.sessionId,paymentIntentId:r.paymentIntentId};
   const decision=production?evaluateMultiPackageApproval({policyRecord:p,payment,review:r,now:now()}):evaluateAutomaticApproval({policy:p?.policy,budget:p?.budget,payment,review:r});
   if(!decision.eligibleForReservation||!uuid(p.sponsorId)||!uuid(p.revision)||!Number.isFinite(p.validUntil)||p.validUntil<=now()||!enabled())return {state:'requires_review'};
   scope=await makeScope({claim,policyRevision:p.revision});
   const a=await scope.store.reserve(r);
   const expires=Math.min(now()+90000,p.validUntil);
   const payload=Buffer.from(JSON.stringify({purpose:'one-standing-policy-line',attemptId:a.attemptId,reviewDigest:liveReviewDigest(r),costUnits:r.creditCostUnits,balanceUnits:r.availableCreditUnits,approverId:p.sponsorId,nonce:randomUUID(),expires})).toString('base64url');
   const token=payload+'.'+createHmac('sha256',approvalKey).update('ks-auto-worker-v1\0'+payload).digest('hex');
   const provider={...scope.provider,async create(r,login){if(!enabled()||await scope.checkDispatch()!==true)throw Error('automatic_dispatch_locked');return scope.provider.create(r,login);}};
   const run=(production?createProductionAutomaticWorker:createAutomaticWorkerCandidate)({env,store:scope.store,provider,payments,review,approvalKey,now});
   const result=await run({...a,approvalToken:token,approverId:p.sponsorId});
   if(result.state!=='credentials_ready')return {state:result.state==='completion_pending'?'completion_pending':'requires_review'};
   // Notification failures must never re-enter provisioning.
   if(!enabled()||typeof notify!=='function')return {state:'notification_pending'};
   try{const n=await notify(claim.sessionId);return {state:n?.status==='sent'?'completed':'notification_pending'};}catch{return {state:'notification_pending'};}
  }catch{return {state:'requires_review'};}
  finally{if(scope?.close)await scope.close().catch(()=>{});}
 };
}

export function createAutomaticScheduledCandidate(deps){return scheduledCore(deps,false);}
export function createProductionAutomaticTick(deps){return scheduledCore(deps,true);}
