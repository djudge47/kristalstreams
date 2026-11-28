// Operational candidate: exact server-only calls, activation disabled until separate approval.
import {createHash} from 'node:crypto';
import {generateStreamingLogin,sealStreamingLogin} from '../../_server/ks-login-envelope.js';
import {verifySavedConsent,verifyExecutionBinding} from '../step12b/ks-saved-consent.js';
const hash=v=>createHash('sha256').update(v).digest('hex');
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail=()=>{throw Error('saved_candidate_binding_required');};
export function createSavedOperationalStore({db,claims,scope,consentToken,env,now=Date.now}){
 const simulation=env?.NODE_ENV==='test'&&db?.kind==='isolated-simulation';
 if(env?.VERCEL_ENV!=='preview'||(!simulation&&(env?.KS_SAVED_EXECUTION_ARMED!=='one-saved-order-one-credit'||db?.kind!=='restricted-postgres')))fail();
 if(claims?.sub!==scope?.approverId||claims?.session_id!==scope?.authSessionId||!Number.isSafeInteger(claims.exp)||claims.exp*1000<=now())fail();
 const auth=()=>{if(claims.exp*1000<=now())fail();return [claims.sub,claims.session_id,claims.exp];};
 let claimId,consentHash;
 const bound=()=>{if(!uuid(claimId)||!consentHash)fail();return [...auth(),claimId,scope.attemptId,consentHash];};
 const run=async(sql,params)=>{const result=await db.transaction(sql,params);if(!Array.isArray(result?.rows)||result.rows.length!==1)fail();return result.rows[0].result;};
 return {
 async reserve(evidence,bouquets){
  const verified=verifySavedConsent({token:consentToken,scope,evidence},env,now());
  if(!Array.isArray(bouquets)||(!simulation&&bouquets.length!==110)||!bouquets.length||bouquets.some(x=>!Number.isSafeInteger(x)||x<=0)||new Set(bouquets).size!==bouquets.length)fail();
  const login=generateStreamingLogin(),envelope=sealStreamingLogin(login,{environment:'preview',ownerId:scope.ownerId,sessionId:scope.sessionId,attemptId:scope.attemptId},env);
  const r=await run('select ks_saved_execution_gateway.reserve_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::text,$6::uuid,$7::text,$8::bigint,$9::timestamptz,$10::timestamptz,$11::integer[],$12::jsonb,$13::text) as result',[...auth(),scope.policyId,verified.consentHash,scope.attemptId,scope.resellerId,evidence.balanceUnits,new Date(evidence.checkedAt).toISOString(),new Date(verified.expiresAt).toISOString(),bouquets,envelope,hash(login.username)]);
  if(r?.state!=='reserved'||r.attemptId!==scope.attemptId||!uuid(r.claimId)||r.mayDispatch!==false)fail();
  claimId=r.claimId;consentHash=verified.consentHash;
  return {state:'reserved',claimId,attemptId:scope.attemptId,mayDispatch:false};
 },
 async load(){
  const r=await run('select ks_saved_execution_gateway.load_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text) as result',bound());
  if(r?.attempt_id!==scope.attemptId||r.user_id!==scope.ownerId||r.checkout_session_id!==scope.sessionId||r.payment_intent_id!==scope.intentId||r.reseller_id!==scope.resellerId||r.package_id!==scope.packageId||!uuid(r.claim_token))fail();
  return r;
 },
 async handoff({evidence,approvalToken,proof,approvalId,approvalExpiry}){
  const b=verifyExecutionBinding({token:consentToken,scope,evidence,approvalToken,claimId},proof,env,now());
  if(!uuid(approvalId)||!Number.isSafeInteger(approvalExpiry)||approvalExpiry<=now()||approvalExpiry>b.expiresAt)fail();
  const r=await run('select ks_saved_execution_gateway.handoff_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::uuid,$8::text,$9::bigint,$10::timestamptz,$11::timestamptz) as result',[...bound(),approvalId,b.approvalTokenHash,b.balanceUnits,new Date(b.evidenceAt).toISOString(),new Date(approvalExpiry).toISOString()]);
  if(simulation){if(r?.may_dispatch!==false||r.candidate_only!==true)fail();return {state:r.state,replayed:r.replayed===true,wouldDispatch:r.would_dispatch===true,mayDispatch:false};}
  if(r?.state!=='dispatching'||r.replayed!==false||r.would_dispatch!==true||r.may_dispatch!==true||r.candidate_only!==false)fail();
  return {state:'dispatching',replayed:false,wouldDispatch:true,mayDispatch:true};
 },
 async record(line,usernameHash){
  if(!line||line.resellerId!==scope.resellerId||line.packageId!==scope.packageId||line.connections!==scope.connections)fail();
  if(await run('select ks_saved_execution_gateway.record_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::text,$8::text,$9::text,$10::text,$11::integer,$12::integer[],$13::timestamptz) as result',[...bound(),line.id,line.resellerId,line.packageId,usernameHash,line.connections,line.bouquetIds,line.expiresAt])!==true)fail();
 },
 async reconcile(){return run('select ks_saved_execution_gateway.reconcile_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text) as result',bound());},
 async complete(username){
  const r=await run('select ks_saved_execution_gateway.complete_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::text) as result',[...bound(),username]);
  if(r?.ok!==true||r.state!=='credentials_ready'||r.claim_id!==claimId||r.attempt_id!==scope.attemptId||r.account_id!==scope.ownerId||r.reference!==scope.sessionId||r.may_dispatch!==false)fail();
  return {state:r.state,replayed:r.replayed===true,mayDispatch:false};
 }
 };
}
