// Test-only integration. No live provider adapter, HTTP endpoint, DB client or role grants.
import {createHash} from 'node:crypto';
import {createGuardedPaidExecutor} from './ks-guarded-paid-executor.js';
import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
import {buildPaidPlanMapping,validateMappedPackage} from './ks-roomba-plan-mapping.js';
import {creditUnits} from './ks-paid-approval.js';
import {generateStreamingLogin,sealStreamingLogin,openStreamingLogin} from './ks-login-envelope.js';
const hash=v=>createHash('sha256').update(v).digest('hex');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const fresh=(t,n)=>Number.isSafeInteger(t)&&t<=n&&n-t<=30000;
const fail=()=>{throw Error('saved_worker_binding_required');};
export function createSavedWorkerRehearsal({scope,store,payments,provider,auth,env,now=Date.now}){
 if(env?.NODE_ENV!=='test'||env?.VERCEL_ENV!=='preview'||[store,payments,provider,auth].some(x=>x?.kind!=='isolated-simulation'))throw Error('isolated_saved_worker_required');
 if(!scope||!['ownerId','approverId','claimId','requestId','attemptId'].every(k=>uuid(scope[k]))||scope.ownerId===scope.approverId
 ||!/^cs_test_[A-Za-z0-9]+$/.test(scope.sessionId)||!/^pi_[A-Za-z0-9]+$/.test(scope.intentId)
 ||!/^[1-9]\d{0,14}$/.test(scope.resellerId)||scope.packageId!=='2'||scope.costUnits!=='1000000'
 ||!['packageFingerprint','consentHash'].every(k=>/^[a-f0-9]{64}$/.test(scope[k]))||!Number.isSafeInteger(scope.expiresAt))fail();
 const packet=(state,replayed=false)=>({state,replayed,simulation:true,mayDispatch:false});
 const actor=async(token,id)=>{const u=await auth.getUser(token);if(!u||u.id!==id||u.emailConfirmed!==true||u.isAnonymous!==false)fail();};
 const payment=async()=>{const s=await payments.retrieve(scope.sessionId);const p=validatePaidSession(s,false,scope.ownerId);verifySettledPaidIntent(s,p,false);
 if(p.sessionId!==scope.sessionId||p.intentId!==scope.intentId||p.tier!=='bronze'||p.connections!==1||p.cents!==2000||p.days!==30
 ||s.client_reference_id!==scope.ownerId||s.metadata.checkout_request_id!==scope.requestId||s.metadata.checkout_binding_version!=='1'||s.metadata.purchase_kind!=='new_service')fail();return s;};
 const snapshot=async()=>{const s=await provider.snapshot();if(!fresh(s?.checkedAt,now())||String(s.account?.id)!==scope.resellerId)fail();
 const entry=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(s.checkedAt).toISOString(),packages:s.packages}).entries.find(x=>x.tier==='bronze'&&x.connections===1);
 const selected=validateMappedPackage(entry,s.packages.find(x=>x.id===entry?.provider.id));
 if(selected.id!==scope.packageId||entry.provider.fingerprint!==scope.packageFingerprint||String(creditUnits(selected.credits))!==scope.costUnits)fail();
 return {s,selected};};
 const bindingHash=()=>hash(JSON.stringify({sessionId:scope.sessionId,ownerId:scope.ownerId,intentId:scope.intentId,tier:'bronze',connections:1,amountCents:2000,resellerId:scope.resellerId,packageFingerprint:scope.packageFingerprint}));
 const context={environment:'preview',ownerId:scope.ownerId,sessionId:scope.sessionId,attemptId:scope.attemptId};
 const load=async()=>{const a=await store.load(scope.attemptId,scope.ownerId);if(!a)return null;if(a.attempt_id!==scope.attemptId||a.user_id!==scope.ownerId||a.checkout_session_id!==scope.sessionId||a.payment_intent_id!==scope.intentId||a.binding_hash!==bindingHash())fail();return a;};
 return {
 async prepare({accessToken}){
 await actor(accessToken,scope.approverId);if(now()>=scope.expiresAt)fail();await payment();const {selected}=await snapshot();
 await store.assertNewCustomer(scope.ownerId);const old=await load();if(old)return packet(old.state,true);
 const login=generateStreamingLogin(),envelope=sealStreamingLogin(login,context,env);
 const result=await store.prepare({claimId:scope.claimId,ownerId:scope.ownerId,approverId:scope.approverId,consentHash:scope.consentHash,attemptId:scope.attemptId,bouquets:selected.bouquetIds,envelope,usernameHash:hash(login.username),bindingHash:bindingHash()});
 if(result?.state!=='reserved'||result.attemptId!==scope.attemptId||result.mayDispatch!==false||typeof result.replayed!=='boolean')fail();
 return packet('reserved',result.replayed);
 },
 async execute({accessToken,approvalToken,confirmation}){
 await actor(accessToken,scope.approverId);if(confirmation!=='SPEND 1 CREDIT')fail();
 const old=await load();if(!old)fail();
 if(old.state==='credentials_ready')return packet(old.state,true);
 if(!['reserved','provider_verified'].includes(old.state))return packet('reconciliation_required',true);
 if(old.state==='reserved'&&now()>=scope.expiresAt)fail();
 let latest;
 const verifiedStore={load:async()=>load(),assertNewCustomer:()=>store.assertNewCustomer(scope.ownerId),
 async begin(attempt,approval){
 if(!latest||now()>=scope.expiresAt||!fresh(latest.checkedAt,now())||approval.approverId!==scope.approverId||approval.costUnits!==scope.costUnits||approval.resellerId!==scope.resellerId)fail();
 const encoded=JSON.parse(Buffer.from(approvalToken.split('.')[0],'base64url').toString('utf8'));
 if(!uuid(encoded.nonce)||hash(approvalToken)!==approval.tokenHash||Date.parse(approval.expiresAt)>scope.expiresAt)fail();
 await store.capture({approvalId:encoded.nonce,claimId:scope.claimId,attemptId:scope.attemptId,approverId:scope.approverId,tokenHash:approval.tokenHash,balanceUnits:approval.balanceUnits,evidenceAt:new Date(latest.checkedAt).toISOString(),expiresAt:approval.expiresAt});
 const result=await store.transfer(encoded.nonce,attempt.claim_token);
 return result?.state==='dispatching'&&result.replayed===false&&result.would_dispatch===true&&result.may_dispatch===false;
 },
 verified:(a,line)=>store.verified(a,line),reconcile:a=>store.reconcile(a),
 complete:(a,username)=>store.complete({claimId:scope.claimId,attemptId:a.attempt_id,token:a.claim_token,ownerId:scope.ownerId,username})};
 const executor=createGuardedPaidExecutor({env,now,store:verifiedStore,payments:{retrieve:payment},provider:{
 snapshot:async()=>{latest=(await snapshot()).s;return latest;},create:(...args)=>provider.create(...args),line:(...args)=>provider.line(...args),account:()=>provider.account()}});
 const result=await executor({attemptId:scope.attemptId,ownerId:scope.ownerId,approverId:scope.approverId,approvalToken,confirmed:true});
 return packet(result.state,result.replayed===true);
 },
 async reveal({accessToken,sessionId}){
 await actor(accessToken,scope.ownerId);if(sessionId!==scope.sessionId)fail();
 const a=await load();if(a?.state!=='credentials_ready'||!Number.isFinite(Date.parse(a.provider_expires_at))||Date.parse(a.provider_expires_at)<=now()||await store.assertCompleted(scope.claimId,scope.attemptId,scope.ownerId)!==true)fail();
 const login=openStreamingLogin(a.login_envelope,context,env);if(hash(login.username)!==a.username_hash)fail();
 return {simulation:true,login};
 }
 };
}
