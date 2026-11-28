// Review-only candidate; no transport, database access, UI route, or execution.
import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const fail=()=>{throw Error('saved_consent_invalid');};
const key=env=>{if(env?.VERCEL_ENV!=='preview'||typeof env.ROOMBA_PREVIEW_SECRET!=='string'||env.ROOMBA_PREVIEW_SECRET.length<32||/\s/.test(env.ROOMBA_PREVIEW_SECRET))fail();return env.ROOMBA_PREVIEW_SECRET;};
const mac=(v,env)=>createHmac('sha256',key(env)).update('ks-saved-consent-v1\0'+v).digest('hex');
const safeEq=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
function bind(s){
 if(!s||!['ownerId','approverId','authSessionId','requestId','policyId','attemptId'].every(k=>uuid(s[k]))||s.ownerId===s.approverId||
 !/^cs_test_[A-Za-z0-9]+$/.test(s.sessionId||'')||!/^pi_[A-Za-z0-9]+$/.test(s.intentId||'')||
 !/^[1-9]\d{0,14}$/.test(s.resellerId||'')||s.packageId!=='2'||!hex(s.packageFingerprint)||s.amountCents!==2000||s.tier!=='bronze'||s.connections!==1||s.costUnits!=='1000000'||s.environment!=='preview'||s.origin!=='https://kristalstreams-gpcoviht9-djudge47-7683s-projects.vercel.app')fail();
 return Object.fromEntries(['ownerId','approverId','authSessionId','requestId','policyId','attemptId','sessionId','intentId','resellerId','packageId','packageFingerprint','amountCents','tier','connections','costUnits','environment','origin'].map(k=>[k,s[k]]));
}
function sign(payload,env){const raw=Buffer.from(JSON.stringify(payload)).toString('base64url');return raw+'.'+mac(raw,env);}
function read(token,env){if(typeof token!=='string'||token.length>4096)fail();const parts=token.split('.');if(parts.length!==2||!/^[A-Za-z0-9_-]+$/.test(parts[0])||!safeEq(parts[1],mac(parts[0],env)))fail();try{return JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));}catch{fail();}}
function fresh(e,now){if(!e||!Number.isSafeInteger(e.checkedAt)||e.checkedAt>now||now-e.checkedAt>30000||typeof e.balanceUnits!=='string'||!/^[1-9]\d{0,12}$/.test(e.balanceUnits)||BigInt(e.balanceUnits)<1000000n||BigInt(e.balanceUnits)>1000000000000n)fail();return {checkedAt:e.checkedAt,balanceUnits:e.balanceUnits};}
export function issueSavedConsent({scope,evidence,confirmation},env,now=Date.now()){
 if(confirmation!=='SPEND 1 CREDIT')fail();const binding=bind(scope),ev=fresh(evidence,now);
 const token=sign({kind:'consent',binding,review:ev,issued:now,expires:now+120000,nonce:randomUUID()},env);
 return {token,consentHash:hash(token),expiresAt:now+120000};
}
export function verifySavedConsent({token,scope,evidence},env,now=Date.now()){
 const p=read(token,env),binding=bind(scope),ev=fresh(evidence,now);
 if(p.kind!=='consent'||JSON.stringify(p.binding)!==JSON.stringify(binding)||!uuid(p.nonce)||!Number.isSafeInteger(p.issued)||!Number.isSafeInteger(p.expires)||p.issued>now||p.expires!==p.issued+120000||now>=p.expires||p.review?.balanceUnits!==ev.balanceUnits)fail();
 return {consentHash:hash(token),binding,review:ev,expiresAt:p.expires};
}
export function bindFreshExecution({token,scope,evidence,approvalToken,claimId},env,now=Date.now()){
 // The legacy fresh approval must be independently verified by the guarded executor.
 // This binds that exact token to the original one-credit consent and immutable claim.
 if(!uuid(claimId)||typeof approvalToken!=='string'||approvalToken.length<20||approvalToken.length>2048)fail();
 const verified=verifySavedConsent({token,scope,evidence},env,now);
 const binding={consentHash:verified.consentHash,claimId,attemptId:verified.binding.attemptId,approverId:verified.binding.approverId,authSessionId:verified.binding.authSessionId,approvalTokenHash:hash(approvalToken),balanceUnits:verified.review.balanceUnits,evidenceAt:verified.review.checkedAt,expiresAt:verified.expiresAt};
 return {binding,proof:mac(JSON.stringify(binding),env)};
}
export function verifyExecutionBinding(input,proof,env,now=Date.now()){
 const expected=bindFreshExecution(input,env,now);if(!safeEq(proof,expected.proof))fail();return expected.binding;
}
