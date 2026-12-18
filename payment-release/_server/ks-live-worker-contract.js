import {paidChoiceProductionEnabled,assertPaidChoiceBouquets} from './ks-paid-choice-production-gates.js';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {creditUnits} from '../../_server/ks-paid-approval.js';
import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
import {validPaidChoiceActivationLogin} from '../../_shared/ks-paid-choice-login.js';
const sha=s=>createHash('sha256').update(s).digest('hex');
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const positive=s=>typeof s==='string'&&/^[1-9]\d{0,14}$/.test(s);
const digest=r=>sha(JSON.stringify([r.sessionId,r.ownerId,r.paymentIntentId,r.tier,r.amountCents,r.resellerId,r.packageId,r.packageMonths,r.connections,r.bouquetIds,r.packageFingerprint,r.creditCostUnits]));
export const liveReviewDigest=digest;
function checkedReview(r,a){
 if(r?.state!=='eligible_for_review'||r.readOnly!==true||r.mayDispatch!==false||r.approvalIssued!==false||r.sessionId!==a.sessionId||r.ownerId!==a.ownerId||r.paymentIntentId!==a.paymentIntentId||!positive(r.resellerId)||!positive(r.packageId)||!['bronze','silver','gold','platinum'].includes(r.tier)||!Number.isSafeInteger(r.amountCents)||r.amountCents<=0||![1,3,6,12].includes(r.packageMonths)||!Number.isInteger(r.connections)||r.connections<1||r.connections>5||!Array.isArray(r.bouquetIds)||!r.bouquetIds.length||r.bouquetIds.some(x=>!Number.isSafeInteger(x)||x<=0)||new Set(r.bouquetIds).size!==r.bouquetIds.length||!/^[a-f0-9]{64}$/.test(r.packageFingerprint||'')||!/^[1-9]\d{0,12}$/.test(r.creditCostUnits||'')||!/^(0|[1-9]\d{0,12})$/.test(r.availableCreditUnits||'')||BigInt(r.availableCreditUnits)<BigInt(r.creditCostUnits)||digest(r)!==a.reviewDigest)throw Error('live_review_changed');
 return r;
}
function approval(token,a,r,key,now,automatic=false){
 if(!Buffer.isBuffer(key)||key.length!==32||typeof token!=='string'||token.length>2048)throw Error('live_approval_required');
 const [payload,sig,extra]=token.split('.');
 if(extra!==undefined||!/^[A-Za-z0-9_-]+$/.test(payload||'')||!/^[a-f0-9]{64}$/.test(sig||''))throw Error('live_approval_required');
 const expected=createHmac('sha256',key).update((automatic?'ks-auto-worker-v1\0':'ks-live-worker-v1\0')+payload).digest();
 if(!timingSafeEqual(expected,Buffer.from(sig,'hex')))throw Error('live_approval_required');
 const x=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
 if(x.purpose!==(automatic?'one-standing-policy-line':'one-new-live-line')||x.attemptId!==a.attemptId||x.reviewDigest!==a.reviewDigest||x.costUnits!==r.creditCostUnits||x.balanceUnits!==r.availableCreditUnits||!uuid(x.approverId)||!uuid(x.nonce)||!Number.isSafeInteger(x.expires)||x.expires<=now||x.expires>now+120000)throw Error('live_approval_changed_or_expired');
 return {...x,approvalHash:sha(token)};
}
function checkLine(line,r,login,now){
 if(!positive(line?.id)||line.username!==login.username||line.passwordVerified!==true||line.resellerId!==r.resellerId||line.packageId!==r.packageId||line.connections!==r.connections||line.trial!==false||line.enabled!==true||line.adminEnabled!==true||JSON.stringify(line.bouquetIds)!==JSON.stringify(r.bouquetIds)||!Number.isFinite(Date.parse(line.expiresAt))||Date.parse(line.expiresAt)<now+r.packageMonths*27*86400000||Date.parse(line.expiresAt)>now+r.packageMonths*32*86400000)throw Error('provider_result_requires_review');
 return line;
}
// Fixture-only orchestration contract. No live transport, RPC implementation,
// approval issuer, scheduler or HTTP route. Never wire a production adapter until
// the durable shared-reseller lock, reservation, encrypted login and commit are verified.
function createWorker({enabled,production=false,automatic=false,paidChoiceRehearsal=false,paidChoiceProduction=false,env={},store,provider,payments,review,approvalKey,now=Date.now}={}){
 return async function run({attemptId,ownerId,approvalToken,approverId}={}){
  if(!enabled()||!uuid(attemptId)||!uuid(ownerId)||(production&&!uuid(approverId)))throw Error('live_worker_locked');
  const a=await store.load(attemptId,ownerId);
  if(!a||a.attemptId!==attemptId||a.ownerId!==ownerId||!/^cs_live_[A-Za-z0-9]+$/.test(a.sessionId||'')||!/^pi_[A-Za-z0-9]+$/.test(a.paymentIntentId||'')||!uuid(a.claimToken))throw Error('live_attempt_unavailable');
  if(a.state==='credentials_ready')return {state:'credentials_ready',replayed:true};
  if(!['reserved','provider_verified'].includes(a.state))return {state:'reconciliation_required',replayed:true};
  const session=await payments.retrieve(a.sessionId,{expand:['payment_intent.latest_charge']});
  const p=validatePaidSession(session,true,ownerId);verifySettledPaidIntent(session,p,true);
  if(session.client_reference_id!==ownerId||p.userId!==ownerId||p.sessionId!==a.sessionId||p.intentId!==a.paymentIntentId)throw Error('live_payment_changed');
  const checkFreshCompletionPayment=async()=>{if(!production)return;if(!enabled())throw Error('live_worker_locked');const s=await payments.retrieve(a.sessionId,{expand:['payment_intent.latest_charge']});const v=validatePaidSession(s,true,ownerId);verifySettledPaidIntent(s,v,true);if(s.client_reference_id!==ownerId||v.sessionId!==a.sessionId||v.intentId!==a.paymentIntentId||v.cents!==p.cents||v.tier!==p.tier||v.connections!==p.connections)throw Error('live_payment_changed');};
  const login=await store.openLogin(a);
  const choice=paidChoiceRehearsal||paidChoiceProduction;
  const loginValid=choice?a.envelope?.version===2&&validPaidChoiceActivationLogin(login,a.credentialMode):a.envelope?.version!==2&&/^[A-Za-z0-9_.-]{8,64}$/.test(login?.username||'')&&/^[A-Za-z0-9_-]{24,64}$/.test(login?.password||'');
  if(!loginValid||sha(login.username)!==a.usernameHash)throw Error('live_login_binding_changed');
  if(a.state==='provider_verified'){
   // No approval or new balance requirement for local completion; reverify saved
   // provider line and payment. Store must atomically recheck eligibility/conflicts.
   const r=a.savedReview;
   if(!r||digest(r)!==a.reviewDigest||r.amountCents!==p.cents||r.tier!==p.tier||r.connections!==p.connections||r.paymentIntentId!==p.intentId)throw Error('saved_review_changed');
   if(paidChoiceProduction)assertPaidChoiceBouquets(r.bouquetIds,env);
   const line=checkLine(await provider.line(a.providerLineId,login,...(choice?[a.credentialMode]:[])),r,login,now());
   if(line.id!==a.providerLineId||Date.parse(line.expiresAt)!==Date.parse(a.providerExpiresAt))throw Error('saved_provider_result_changed');
   try{await checkFreshCompletionPayment();if(await store.complete(a,login.username)!==true)throw Error('completion_failed');}catch{return {state:'completion_pending',replayed:true};}
   return {state:'credentials_ready',replayed:true};
  }
  const r=checkedReview(await review({sessionId:a.sessionId,ownerId}),a);
  if(r.tier!==p.tier||r.connections!==p.connections||r.amountCents!==p.cents)throw Error('live_review_changed');
  const grant=approval(approvalToken,a,r,approvalKey,now(),automatic);
  if(production&&grant.approverId!==approverId)throw Error('live_approval_operator_changed');
  // begin must atomically claim an immutable attempt and one shared reseller lock.
  // A lost reply is not permission to dispatch. No automatic retries.
  try{if(await store.begin(a,grant,r)!==true)return {state:'reconciliation_required',replayed:true};}catch{return {state:'reconciliation_required',replayed:true};}
  let line;
  try{
   if(production){
    if(!enabled())throw Error('live_worker_locked');
    const latest=await payments.retrieve(a.sessionId,{expand:['payment_intent.latest_charge']});
    const fresh=validatePaidSession(latest,true,ownerId);verifySettledPaidIntent(latest,fresh,true);
    if(latest.client_reference_id!==ownerId||fresh.sessionId!==a.sessionId||fresh.intentId!==a.paymentIntentId||fresh.cents!==p.cents||fresh.tier!==p.tier||fresh.connections!==p.connections)throw Error('live_payment_changed');
    const balance=await provider.account();
    if(String(balance?.id)!==r.resellerId||creditUnits(balance.credits)!==BigInt(r.availableCreditUnits))throw Error('live_balance_changed');
    if(!enabled())throw Error('live_worker_locked');
   }
   approval(approvalToken,a,r,approvalKey,now(),automatic);
   if(paidChoiceProduction)assertPaidChoiceBouquets(r.bouquetIds,env);
   const created=checkLine(await provider.create(r,login,...(choice?[a.credentialMode]:[])),r,login,now());
   line=checkLine(await provider.line(created.id,login,...(choice?[a.credentialMode]:[])),r,login,now());
   if(line.id!==created.id||Date.parse(line.expiresAt)!==Date.parse(created.expiresAt))throw Error('provider_result_changed');
   const account=await provider.account();
   if(String(account?.id)!==r.resellerId||creditUnits(account.credits)!==BigInt(r.availableCreditUnits)-BigInt(r.creditCostUnits))throw Error('provider_credit_mismatch');
   if(await store.verified(a,line,r)!==true)throw Error('provider_result_not_saved');
  }catch{try{await store.markUncertain(a);}catch{}return {state:'reconciliation_required',replayed:false};}
  try{await checkFreshCompletionPayment();if(await store.complete(a,login.username)!==true)throw Error('completion_failed');}catch{return {state:'completion_pending',replayed:false};}
  return {state:'credentials_ready',replayed:false};
 };
}

export function createLiveWorkerContract({env={},...deps}={}){return createWorker({...deps,paidChoiceRehearsal:false,paidChoiceProduction:false,enabled:()=>env.VERCEL_ENV==='preview'&&env.KS_LIVE_WORKER_SIMULATION==='true'});}
export function liveExecutionEnabled(env){return env.VERCEL_ENV==='production'&&env.KS_LIVE_WORKER_ENABLED==='true'&&env.KS_LIVE_EXECUTION_STORE_ENABLED==='true'&&env.KS_LIVE_PROVIDER_READ_ENABLED==='true'&&env.KS_LIVE_PROVIDER_WRITE_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false'&&env.KS_LIVE_RECEIPT_ONLY_ENABLED==='true';}
// Internal production candidate, not registered as an HTTP route or scheduler.
export function createProductionLiveWorker({env={},...deps}={}){return createWorker({...deps,production:true,paidChoiceRehearsal:false,paidChoiceProduction:false,enabled:()=>liveExecutionEnabled(env)});}

// Automatic candidate is explicitly rehearsal-only until production credentials,
// policy administration and scheduler controls are separately reviewed.
export function createAutomaticWorkerCandidate({env={},...deps}={}){return createWorker({...deps,production:true,automatic:true,paidChoiceRehearsal:false,paidChoiceProduction:false,enabled:()=>env.KS_AUTO_EXECUTION_CANDIDATE==='fixture'&&env.VERCEL_ENV==='production'&&liveExecutionEnabled(env)});}

// Production automatic pilot is separate from the manual operator route and fixture switches.
export function automaticProductionEnabled(env){return liveExecutionEnabled(env)&&env.KS_LIVE_RUNTIME_ENABLED==='true'&&env.KS_LIVE_PILOT_RELEASE_MODE==='automatic'&&env.KS_LIVE_OPERATOR_ROUTE_ENABLED==='false'&&!env.KS_AUTO_EXECUTION_CANDIDATE&&!env.KS_AUTO_SCHEDULE_CANDIDATE;}
export function createProductionAutomaticWorker({env={},...deps}={}){return createWorker({...deps,production:true,automatic:true,paidChoiceRehearsal:false,paidChoiceProduction:false,enabled:()=>automaticProductionEnabled(env)});}

// Separate unregistered rehearsal only; no production factory opts in.
export function createPaidChoiceAutomaticWorkerRehearsal({env={},...deps}={}){return createWorker({...deps,production:true,automatic:true,paidChoiceRehearsal:true,paidChoiceProduction:false,enabled:()=>env.KS_PAID_CHOICE_REHEARSAL==='fixture-only'&&env.KS_PAID_CHOICE_ENABLED!=='true'&&env.KS_AUTO_EXECUTION_CANDIDATE==='fixture'&&liveExecutionEnabled(env)});}

export function createProductionPaidChoiceAutomaticWorker({env={},...deps}={}){return createWorker({...deps,env,production:true,automatic:true,paidChoiceProduction:true,paidChoiceRehearsal:false,enabled:()=>paidChoiceProductionEnabled(env)&&automaticProductionEnabled(env)});}
