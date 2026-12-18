// Shared activation reservation core. reserveOrLoad must use the atomic
// choice-specific transaction; the original v1 reservation is not a fallback.
import {paidChoiceProductionEnabled} from './ks-paid-choice-production-gates.js';
import {randomUUID} from 'node:crypto';
import {getPlan} from '../../_server/ks-payment-validation.js';
import {liveReviewDigest} from './ks-live-worker-contract.js';
import {paidChoiceOrderDigest} from './ks-paid-choice-checkout-rehearsal.js';
import {parsePaidCredentialChoice} from './ks-paid-credential-reservation.js';
import {materializePaidChoiceActivation,sealPaidChoiceActivation,openPaidChoiceActivation,paidChoiceUsernameHash} from './ks-paid-choice-activation-envelope.js';

const fail=()=>new Error('paid_choice_attempt_requires_review');
const open=env=>env?.KS_PAID_CHOICE_REHEARSAL==='fixture-only'&&env.KS_PAID_CHOICE_ENABLED!=='true';
const context=a=>({attemptId:a.attemptId,choiceId:a.choiceId,mode:a.credentialMode,orderDigest:a.orderDigest,ownerId:a.ownerId,paymentIntentId:a.paymentIntentId,requestId:a.requestId,reviewDigest:a.reviewDigest,sessionId:a.sessionId});
function openCore(a,env,production=false){
 if(!(production?paidChoiceProductionEnabled(env):open(env))||a?.envelope?.version!==2)throw fail();
 const p=openPaidChoiceActivation(a.envelope,context(a),env);
 if(paidChoiceUsernameHash(p.username)!==a.usernameHash)throw fail();
 return {username:p.username,password:p.password};
}

function reserveCore({env={},readHandoff,reserveOrLoad}={},production=false){
 return async function reserve(r){
  if(!(production?paidChoiceProductionEnabled(env):open(env))||r?.state!=='eligible_for_review'||r.readOnly!==true||r.mayDispatch!==false||r.approvalIssued!==false||typeof readHandoff!=='function'||typeof reserveOrLoad!=='function')throw fail();
  const p=getPlan(r.tier,r.connections);if(p.tier!==r.tier||p.connections!==r.connections||p.cents!==r.amountCents)throw fail();
  // The handoff independently re-reads settled Stripe payment and bound receipt.
  const h=await readHandoff(r.sessionId,r.ownerId),parsed=parsePaidCredentialChoice(h?.choice);
  if(!parsed.ok||h.ownerId!==r.ownerId||h.reference!==r.sessionId||h.paymentIntentId!==r.paymentIntentId||h.orderDigest!==paidChoiceOrderDigest(r.tier,r.connections))throw fail();
  const a={attemptId:randomUUID(),choiceId:h.choiceId,requestId:h.requestId,ownerId:h.ownerId,sessionId:h.reference,paymentIntentId:h.paymentIntentId,orderDigest:h.orderDigest,reviewDigest:liveReviewDigest(r),credentialMode:parsed.choice.mode};
  const proposed=materializePaidChoiceActivation(parsed.choice);
  const saved=await reserveOrLoad({...a,envelope:sealPaidChoiceActivation(proposed,context(a),env),usernameHash:paidChoiceUsernameHash(proposed.username)},r);
  // The store can return the existing winner on retries. An uncommitted random
  // candidate is discarded; only one stored login ever reaches the worker.
  if(!saved||!['reserved','dispatching','provider_verified','reconciliation_required','credentials_ready'].includes(saved.state)||['choiceId','requestId','ownerId','sessionId','paymentIntentId','orderDigest','reviewDigest','credentialMode'].some(k=>saved[k]!==a[k]))throw fail();
  const profile=openPaidChoiceActivation(saved.envelope,context(saved),env);
  if(profile.displayName!==parsed.choice.displayName||paidChoiceUsernameHash(profile.username)!==saved.usernameHash||(parsed.choice.mode==='custom'&&(profile.username!==parsed.choice.username||profile.password!==parsed.choice.password)))throw fail();
  return {attemptId:saved.attemptId,ownerId:saved.ownerId,state:saved.state};
 };
}

export const openPaidChoiceAttemptLogin=(a,env)=>openCore(a,env,false);
export const openProductionPaidChoiceAttemptLogin=(a,env)=>openCore(a,env,true);
export const createPaidChoiceActivationReservationRehearsal=deps=>reserveCore(deps,false);
export const createProductionPaidChoiceActivationReservation=deps=>reserveCore(deps,true);
