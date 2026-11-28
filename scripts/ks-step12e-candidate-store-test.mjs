import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSavedCandidateStore} from '../review-only/step12e/ks-candidate-store.js';
import {issueSavedConsent,bindFreshExecution} from '../review-only/step12b/ks-saved-consent.js';
import {openStreamingLogin} from '../_server/ks-login-envelope.js';
const clock=Date.UTC(2030,0,1),env={NODE_ENV:'test',VERCEL_ENV:'preview',ROOMBA_PREVIEW_SECRET:'fictional-only-12345678901234567890',KS_LOGIN_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')};
const scope={ownerId:randomUUID(),approverId:randomUUID(),authSessionId:randomUUID(),requestId:randomUUID(),policyId:randomUUID(),attemptId:randomUUID(),sessionId:'cs_test_Fictional',intentId:'pi_Fictional',resellerId:'99999',packageId:'2',packageFingerprint:'a'.repeat(64),amountCents:2000,tier:'bronze',connections:1,costUnits:'1000000',environment:'preview',origin:'https://kristalstreams-gpcoviht9-djudge47-7683s-projects.vercel.app'};
const claims={sub:scope.approverId,session_id:scope.authSessionId,exp:clock/1000+300},evidence={checkedAt:clock,balanceUnits:'22000000'},consent=issueSavedConsent({scope,evidence,confirmation:'SPEND 1 CREDIT'},env,clock);
const claimId=randomUUID(),calls=[];let row,override,clockNow=clock;
const db={kind:'isolated-simulation',async transaction(sql,p){calls.push({sql,p});assert.equal(p[0],claims.sub);assert.equal(p[1],claims.session_id);assert.equal(p[2],claims.exp);let result;
 if(sql.includes('.reserve_saved_candidate(')){assert.equal(p.length,13);assert.equal(p[4],consent.consentHash);row={attempt_id:scope.attemptId,user_id:scope.ownerId,checkout_session_id:scope.sessionId,payment_intent_id:scope.intentId,reseller_id:scope.resellerId,package_id:scope.packageId,claim_token:randomUUID(),login_envelope:p[11],username_hash:p[12],state:'reserved'};result={state:'reserved',attemptId:scope.attemptId,claimId,mayDispatch:false};}
 else {assert.deepEqual(p.slice(3,6),[claimId,scope.attemptId,consent.consentHash]);if(sql.includes('.load_saved_candidate('))result=row;
 else if(sql.includes('.handoff_saved_candidate(')){assert.equal(p.length,11);result={state:'dispatching',would_dispatch:true,may_dispatch:false,candidate_only:true,replayed:false};}
 else if(sql.includes('.record_saved_candidate(')){assert.equal(p.length,13);result=true;}
 else if(sql.includes('.reconcile_saved_candidate('))result=true;
 else if(sql.includes('.complete_saved_candidate(')){assert.equal(p.length,7);result={ok:true,state:'credentials_ready',claim_id:claimId,attempt_id:scope.attemptId,account_id:scope.ownerId,reference:scope.sessionId,may_dispatch:false,replayed:false};}
 else throw Error('unexpected query');}
 return {rows:[{result:override??result}]};}};
const config={db,claims,scope,consentToken:consent.token,env,now:()=>clockNow},s=createSavedCandidateStore(config);
let count=0;async function check(name,fn){await fn();count++;console.log('PASS: '+name);}
await check('isolated test adapter only',async()=>{assert.throws(()=>createSavedCandidateStore({...config,env:{...env,NODE_ENV:'production'}}));assert.throws(()=>createSavedCandidateStore({...config,db:{...db,kind:'real'}}));});
await check('session identity and expiry gate',async()=>{assert.throws(()=>createSavedCandidateStore({...config,claims:{...claims,sub:randomUUID()}}));assert.throws(()=>createSavedCandidateStore({...config,claims:{...claims,exp:clock/1000}}));});
await check('unreserved read denied',async()=>{await assert.rejects(()=>s.load());assert.equal(calls.length,0);});
await check('atomic reservation binds ciphertext and consent',async()=>{const r=await s.reserve(evidence,[1,2]);assert.equal(r.claimId,claimId);assert.equal(r.mayDispatch,false);const l=openStreamingLogin(row.login_envelope,{environment:'preview',ownerId:scope.ownerId,sessionId:scope.sessionId,attemptId:scope.attemptId},env);assert.ok(!JSON.stringify(row).includes(l.password));});
await check('exact stored attempt read',async()=>{assert.equal((await s.load()).attempt_id,scope.attemptId);override={...row,user_id:randomUUID()};await assert.rejects(()=>s.load());override=undefined;});
const approvalToken='fictional-approval-token-not-a-real-secret',proof=bindFreshExecution({token:consent.token,scope,evidence,approvalToken,claimId},env,clock).proof,packet={evidence,approvalToken,proof,approvalId:randomUUID(),approvalExpiry:clock+60000};
await check('handoff requires linked consent proof',async()=>{const n=calls.length;await assert.rejects(()=>s.handoff({...packet,proof:'b'.repeat(64)}));assert.equal(calls.length,n);});
await check('handoff remains non-dispatching even if database requests dispatch',async()=>{assert.equal((await s.handoff(packet)).mayDispatch,false);override={state:'dispatching',may_dispatch:true,candidate_only:true};await assert.rejects(()=>s.handoff(packet));override=undefined;});
await check('record and complete are exact order calls',async()=>{await s.record({id:'99901',resellerId:scope.resellerId,packageId:'2',connections:1,bouquetIds:[1,2],expiresAt:new Date(clock+30*86400000).toISOString()},row.username_hash);assert.equal((await s.complete('fictional_username')).state,'credentials_ready');assert.equal(await s.reconcile(),true);});
await check('wrong completion response and expired session fail closed',async()=>{override={ok:true,state:'credentials_ready',claim_id:claimId,attempt_id:scope.attemptId,account_id:randomUUID(),reference:scope.sessionId,may_dispatch:false};await assert.rejects(()=>s.complete('fictional_username'));override=undefined;clockNow=clock+301000;await assert.rejects(()=>s.load());});
console.log('KS_STEP12E_TOTAL '+count);assert.equal(count,9);
