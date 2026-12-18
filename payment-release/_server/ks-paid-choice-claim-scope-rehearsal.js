// Claim-scoped adapter shared by fixture and the explicitly gated mixed worker.
// The database, never a browser field, selects the credential version.
import {paidChoiceProductionEnabled,assertPaidChoiceBouquets} from './ks-paid-choice-production-gates.js';
import {createProductionExecutionStore} from './ks-live-execution-store.js';
import {readPaidChoiceForFulfillmentRehearsal,readProductionPaidChoiceForFulfillment} from './ks-paid-choice-fulfillment-rehearsal.js';
import {createPaidChoiceActivationReservationRehearsal,openPaidChoiceAttemptLogin,createProductionPaidChoiceActivationReservation,openProductionPaidChoiceAttemptLogin} from './ks-paid-choice-activation-reservation-rehearsal.js';
const ops={ks_reserve_live_provisioning:'reserve',ks_load_live_provisioning:'load',ks_verify_live_provisioning:'verify',ks_uncertain_live_provisioning:'uncertain',ks_commit_live_paid_setup:'complete'};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const reserveArgs=(a,r)=>({p_attempt:a.attemptId,p_owner:a.ownerId,p_session:a.sessionId,p_intent:a.paymentIntentId,p_digest:a.reviewDigest,p_reseller:r.resellerId,p_package:r.packageId,p_months:r.packageMonths,p_connections:r.connections,p_cost:r.creditCostUnits,p_bouquets:r.bouquetIds,p_fingerprint:r.packageFingerprint,p_envelope:a.envelope,p_username_hash:a.usernameHash});
async function scopeCore({env={},claim,policyRevision,query,admin,stripe,provider,reviewedAt,expectedVersion}={},production=false){
 const enabled=()=>production?paidChoiceProductionEnabled(env):env.KS_PAID_CHOICE_REHEARSAL==='fixture-only'&&env.KS_PAID_CHOICE_ENABLED!=='true'&&env.KS_AUTO_EXECUTION_CANDIDATE==='fixture'&&env.KS_AUTO_SCHEDULE_CANDIDATE==='fixture';
 if(!enabled()||claim?.state!=='claimed_no_dispatch'||claim.mayDispatch!==false||!uuid(claim.claimId)||!uuid(claim.ownerId)||!uuid(policyRevision)||typeof query!=='function'||typeof reviewedAt!=='function'||!provider)throw Error('paid_choice_scope_locked');
 const q=(sql,args)=>{if(!enabled())throw Error('paid_choice_scope_locked');return query(sql,args);};
 const invoke=(operation,args={})=>q('select ks_auto_execution_gateway.invoke_claim($1::uuid,$2::text,$3::jsonb) as v',[claim.claimId,operation,JSON.stringify(args)]);
 const version=await q('select ks_paid_choice_private.activation_version_for_claim($1::uuid) as v',[claim.claimId]);
 if((version!==1&&version!==2)||(production&&version!==expectedVersion))throw Error('paid_choice_version_unknown');
 const client={async rpc(name,args){try{
  if(name==='ks_begin_live_provisioning')return {data:await q('select ks_auto_execution_gateway.begin_claim($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::uuid,$7::text,$8::timestamptz,$9::bigint,$10::timestamptz) as v',[claim.claimId,args.p_attempt,args.p_claim,args.p_owner,args.p_digest,policyRevision,args.p_approval_hash,args.p_expires_at,args.p_balance,new Date(reviewedAt()).toISOString()])};
  if(!Object.hasOwn(ops,name))throw Error('paid_choice_operation_denied');
  return {data:await invoke(ops[name],args)};
 }catch{return {error:true};}}};
 const base=createProductionExecutionStore({env,client});
 const common={credentialVersion:version,provider,checkDispatch:()=>invoke('check_dispatch')};
 if(version===1)return {...common,store:base};
 // A missing receipt, bad ciphertext or ambiguous response is a hard failure,
 // never grounds to invoke the original random-login reservation.
 const handoffDB={...admin,async rpc(name,args){
  if(name!=='ks_read_paid_checkout_choice_for_fulfillment')return admin.rpc(name,args);
  try{return {data:await q('select ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment($1::uuid,$2::uuid,$3::text,$4::text,$5::text) as v',[args.p_owner,args.p_request_id,args.p_session_id,args.p_payment_intent_id,args.p_order_digest])};}catch{return {error:true};}
 }};
 const createReserve=production?createProductionPaidChoiceActivationReservation:createPaidChoiceActivationReservationRehearsal;
 const handoff=production?readProductionPaidChoiceForFulfillment:readPaidChoiceForFulfillmentRehearsal;
 const reserve=createReserve({env,readHandoff:(reference,ownerId)=>handoff({env,admin:handoffDB,stripe,ownerId,reference}),reserveOrLoad:(a,r)=>q('select ks_paid_choice_private.reserve_activation($1::uuid,$2::jsonb,$3::uuid,$4::uuid,$5::text,$6::text) as v',[claim.claimId,JSON.stringify(reserveArgs(a,r)),a.choiceId,a.requestId,a.orderDigest,a.credentialMode])});
 return {...common,store:{...base,reserve:r=>{if(production)assertPaidChoiceBouquets(r.bouquetIds,env);return reserve(r);},load:(attemptId,ownerId)=>q('select ks_paid_choice_private.load_activation($1::uuid,$2::uuid,$3::uuid) as v',[claim.claimId,attemptId,ownerId]),openLogin:a=>(production?openProductionPaidChoiceAttemptLogin:openPaidChoiceAttemptLogin)(a,env)}};
}

export const createPaidChoiceClaimScopeRehearsal=deps=>scopeCore(deps,false);
export const createProductionPaidChoiceClaimScope=deps=>scopeCore(deps,true);
