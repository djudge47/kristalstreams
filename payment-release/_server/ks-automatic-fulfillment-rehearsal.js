// Local rehearsal only. This module must never be wired into a production route,
// operator session, scheduler or actual provider. It does not issue approval tokens.
// The existing worker performs its own independent payment/review/claim checks.
import {evaluateAutomaticApproval} from './ks-automatic-approval-policy.js';
import {liveReviewDigest} from './ks-live-worker-contract.js';

export function createAutomaticFulfillmentRehearsal({env={},readSnapshot,reserveBudget,runFixtureWorker,recordOutcome}={}){
 const enabled=()=>env.VERCEL_ENV==='preview'&&env.KS_LIVE_WORKER_SIMULATION==='true'&&env.KS_AUTO_FULFILLMENT_REHEARSAL==='true'&&env.KS_LIVE_PROVIDER_WRITE_ENABLED!=='true'&&env.KS_LIVE_RUNTIME_ENABLED!=='true';
 const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
 return async ({attemptId,ownerId}={})=>{
  if(!enabled()||!uuid(attemptId)||!uuid(ownerId))return {state:'rehearsal_locked'};
  let snapshot;
  try{snapshot=await readSnapshot({attemptId,ownerId});}catch{return {state:'review_unavailable'};}
  const {attempt:a,review:r,payment:p}=snapshot||{};
  if(!a||!r||!p||a.attemptId!==attemptId||a.ownerId!==ownerId||a.state!=='reserved'||a.sessionId!==p.sessionId||a.paymentIntentId!==p.paymentIntentId||p.ownerId!==ownerId||a.reviewDigest!==liveReviewDigest(r))return {state:'binding_requires_review'};
  if(!evaluateAutomaticApproval(snapshot).eligibleForReservation)return {state:'policy_denied'};
  if(!enabled())return {state:'rehearsal_locked'};
  let reserved;
  try{reserved=await reserveBudget({attemptId,ownerId,sessionId:p.sessionId,paymentIntentId:p.paymentIntentId,resellerId:r.resellerId,reviewDigest:a.reviewDigest,costUnits:r.creditCostUnits,balanceUnits:r.availableCreditUnits});}catch{return {state:'reservation_requires_review'};}
  if(reserved!=='reserved_no_dispatch')return {state:'reservation_denied'};
  // Lost reservation response, unknown worker state, or failed outcome persistence
  // must never trigger an automatic retry. Keep the reservation charged to budget.
  if(!enabled())return {state:'reservation_requires_review'};
  let result;
  try{result=await runFixtureWorker({attemptId,ownerId});}catch{return {state:'reservation_requires_review'};}
  const state=result?.state==='credentials_ready'?'settled':'uncertain';
  try{if(await recordOutcome({attemptId,state})!==true)return {state:'reservation_requires_review'};}catch{return {state:'reservation_requires_review'};}
  return {state:state==='settled'?'fixture_completed':'fixture_requires_review'};
 };
}
