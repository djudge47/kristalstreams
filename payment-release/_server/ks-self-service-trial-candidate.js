// Fixture-only orchestration for self-service 36-hour trials. No network,
// production store, HTTP route, scheduler or live provider adapter is wired.
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {parseStreamingCredentialChoice,validStreamingLogin,validStreamingProfile} from '../../_shared/ks-streaming-credential-choice.js';
const HOUR=3600000;
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const id=s=>typeof s==='string'&&/^[1-9]\d{0,14}$/.test(s);
const groups=a=>{if(!Array.isArray(a)||a.length<1||a.length>2000||a.some(x=>!Number.isInteger(x)||x<1||x>2147483647)||new Set(a).size!==a.length)throw Error('package_unverified');return [...a].sort((x,y)=>x-y);};
const balance=x=>{if(!['string','number'].includes(typeof x)||!/^\d{1,7}(?:\.\d{1,6})?$/.test(String(x))||Number(x)>1000000)throw Error('balance_unverified');const [a,b='']=String(x).split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'));};
const state=(s,extra={})=>({state:s,...extra});
const isReady=a=>a?.state==='credentials_ready';
function identity(user,key){
 if(!uuid(user?.id)||user.is_anonymous!==false||!Number.isFinite(Date.parse(user.email_confirmed_at))||typeof user.email!=='string')return null;
 const email=user.email.trim().toLowerCase();
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return null;
 return {ownerId:user.id,email,confirmedAt:user.email_confirmed_at,emailHash:createHmac('sha256',key).update('ks-trial-email-v1\0'+email).digest('hex'),...(uuid(user.sessionId)?{sessionId:user.sessionId}:{})};
}
const aad=a=>Buffer.from(JSON.stringify(['ks-trial-login-v1',a.attemptId,a.ownerId,a.emailHash,a.resellerId]));
function seal(key,a,login){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad(a));const ciphertext=Buffer.concat([c.update(JSON.stringify(login),'utf8'),c.final()]);return {v:1,iv:iv.toString('base64url'),tag:c.getAuthTag().toString('base64url'),ciphertext:ciphertext.toString('base64url')};}
const usernameReservationKey=username=>createHash('sha256').update('ks-streaming-username/v1:'+username.toLowerCase()).digest('hex');
function open(key,a,publicCredentials=false){const e=a.loginEnvelope;if(e?.v!==1||typeof e.iv!=='string'||typeof e.tag!=='string'||typeof e.ciphertext!=='string'||e.ciphertext.length>512)throw Error('invalid_envelope');const iv=Buffer.from(e.iv,'base64url'),tag=Buffer.from(e.tag,'base64url');if(iv.length!==12||tag.length!==16)throw Error('invalid_envelope');const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(aad(a));d.setAuthTag(tag);const login=JSON.parse(Buffer.concat([d.update(Buffer.from(e.ciphertext,'base64url')),d.final()]).toString('utf8'));if(publicCredentials?(!validStreamingProfile(login)||a.usernameKey!==usernameReservationKey(login.username)):!validStreamingLogin(login))throw Error('invalid_login');return login;}
function review(snapshot,expectedResellerId,now){
 const p=snapshot?.packages?.filter(x=>x.id==='1');
 if(!id(expectedResellerId)||snapshot?.account?.id!==expectedResellerId||!Number.isSafeInteger(snapshot.checkedAt)||snapshot.checkedAt>now||now-snapshot.checkedAt>30000||p?.length!==1||p[0].issues?.length!==0||p[0].maxConnections!==1||p[0].trial?.count!==36||p[0].trial?.unit!=='hours'||p[0].trial?.credits!==0)throw Error('package_unverified');
 return {resellerId:expectedResellerId,packageId:'1',connections:1,hours:36,creditCostUnits:'0',bouquetIds:groups(p[0].bouquets),balanceBefore:balance(snapshot.account.credits).toString()};
}
function lineCheck(line,a,login,now){
 const expiration=Date.parse(line?.expiresAt);
 if(!id(line?.id)||line.username!==login.username||line.passwordVerified!==true||line.resellerId!==a.resellerId||line.packageId!=='1'||line.connections!==1||line.trial!==true||line.enabled!==true||line.adminEnabled!==true||JSON.stringify(groups(line.bouquetIds))!==JSON.stringify(a.bouquetIds)||!Number.isFinite(expiration)||expiration<=now||Math.abs(expiration-(a.dispatchAt+36*HOUR))>10*60000)throw Error('provider_result_unverified');
 return {lineId:line.id,expiresAt:new Date(expiration).toISOString(),connections:1};
}
function owned(a,i){return a?.ownerId===i.ownerId&&a.emailHash===i.emailHash&&uuid(a.attemptId);}
function status(a,now,live=false){
 if(isReady(a))return Date.parse(a.expiresAt)>now?state('credentials_ready',{expiresAt:a.expiresAt,connections:1,...(live?{attemptId:a.attemptId}:{})}):state('trial_expired');
 if(a?.state==='provider_verified')return state('completion_pending');
 if(a?.state==='dispatching'||a?.state==='reconciliation_required')return state('reconciliation_required');
 return state('unavailable');
}
// `store.claim` MUST transact: verified owner, no paid entitlement/paid pending
// checkout, no legacy trial/CRM trial, email and user dedup, daily limit, global
// shared reseller dispatch lock, encrypted login/claim persisted before POST.
// `markVerified` MUST retain the claim and lock; `complete` must atomically
// commit CRM, profile, owner login and outbox, then release shared dispatch lock.
// `markUncertain` retains both dedup and shared lock; never automatically re-POST.
const fixtureEnabled=env=>env.VERCEL_ENV==='preview'&&env.KS_SELF_SERVICE_TRIAL_MODE==='fixture';
export const trialPilotEnabled=env=>env.VERCEL_ENV==='production'&&env.KS_SELF_SERVICE_TRIAL_ENABLED==='true'&&env.KS_TRIAL_PILOT_ONLY==='true';
export function createSelfServiceTrialCandidate(options={}){return createTrialFlow(options,()=>fixtureEnabled(options.env||{}),false);}
// Separate production gates: read existing logins after admission closes, but
// require explicit activation and provider-write switches before any create.
export const publicTrialRuntimeEnabled=env=>env.VERCEL_ENV==='production'&&env.KS_PUBLIC_TRIAL_RUNTIME_ENABLED==='true';
export const publicTrialActivationEnabled=env=>publicTrialRuntimeEnabled(env)&&env.KS_PUBLIC_TRIAL_ACTIVATION_ENABLED==='true'&&env.KS_TRIAL_PROVIDER_WRITE_ENABLED==='true';
export function createSelfServicePublicTrialLive(options={}){return createTrialFlow(options,()=>publicTrialActivationEnabled(options.env||{}),true,true);}
export function createSelfServicePublicTrialLiveCredentialReader(options={}){return createTrialCredentialReader(options,()=>publicTrialRuntimeEnabled(options.env||{}),true,true);}
export function createSelfServiceTrialPilot(options={}){return createTrialFlow(options,()=>trialPilotEnabled(options.env||{}),true);}
// Public credential selection is REHEARSAL ONLY. No live route or provider can
// enable it. Future worker must implement budgeted admission and atomically
// reserve mailbox + case-folded username + encrypted attempt + shared reseller.
const publicFixtureEnabled=env=>fixtureEnabled(env)&&env.KS_PUBLIC_TRIAL_CREDENTIALS_MODE==='fixture';
export function createSelfServicePublicTrialCandidate(options={}){return createTrialFlow(options,()=>publicFixtureEnabled(options.env||{}),false,true);}
function createTrialFlow({auth,store,provider,emailKey,loginKey,expectedResellerId,now=Date.now}={},enabled,live,publicCredentials=false){
 const keysOK=()=>Buffer.isBuffer(emailKey)&&Buffer.isBuffer(loginKey)&&emailKey.length===32&&loginKey.length===32&&!emailKey.equals(loginKey);
 const complete=async(a,i)=>{
  if(!enabled()||!owned(a,i)||a.state!=='provider_verified')return state('completion_pending');
  try{
   const profile=open(loginKey,a,publicCredentials);const login={username:profile.username,password:profile.password};const exact=lineCheck(await provider.line(a.lineId,login),a,login,now());
   if(exact.lineId!==a.lineId||exact.expiresAt!==a.expiresAt)throw Error('verified_line_changed');
   if(!enabled()||await store.complete(a.attemptId,i,exact,login.username)!==true)return state('completion_pending');
   return status({...a,state:'credentials_ready'},now(),live);
  }catch{return state('completion_pending');}
 };
 return async function start({accessToken,credentialChoice}={}){
  if(!enabled()||!keysOK())return state('locked');
  if(!publicCredentials&&credentialChoice!==undefined)return state('invalid_credentials');
  if(publicCredentials&&(typeof store?.admit!=='function'||typeof store?.claimPublic!=='function'))return state('locked');
  if(typeof accessToken!=='string'||accessToken.length<8||accessToken.length>8192||/\s/.test(accessToken))return state('sign_in_required');
  let i,a;
  try{
   i=identity(await auth.getUser(accessToken),emailKey);if(!i||((live||publicCredentials)&&!uuid(i.sessionId)))return state('verified_email_required');
   const prior=await store.inspect(i);
   if(prior?.state==='existing'){
    if(!owned(prior.attempt,i))return state('not_eligible');
    return prior.attempt.state==='provider_verified'?complete(prior.attempt,i):status(prior.attempt,now(),live);
   }
   if(prior?.state!=='eligible')return state('not_eligible');
   let choice={mode:'generated'},admission;
   if(publicCredentials){
    const parsed=parseStreamingCredentialChoice(credentialChoice);
    if(!parsed.ok)return state('invalid_credentials',{reason:parsed.reason});
    choice=parsed.choice;
    admission=await store.admit(i);if(!uuid(admission))return state('not_eligible_or_busy');
   }
   const r=review(await provider.snapshot(),expectedResellerId,now());
   const login=choice.mode==='custom'?{username:choice.username,password:choice.password}:{username:'kst_'+randomBytes(12).toString('hex'),password:randomBytes(32).toString('base64url')};
   a={...r,ownerId:i.ownerId,emailHash:i.emailHash,usernameHash:createHash('sha256').update(login.username).digest('hex'),attemptId:randomUUID(),dispatchAt:now()};a.loginEnvelope=seal(loginKey,a,publicCredentials?{...login,displayName:choice.displayName}:login);
   if(publicCredentials)a.usernameKey=usernameReservationKey(login.username);
   if(!enabled())return state('locked');
   // A failed/lost claim response never authorizes POST, even if DB committed.
   let claimed;try{claimed=publicCredentials?await store.claimPublic(a,i,admission):await store.claim(a,i);}catch{return state('reconciliation_required');}
   if(claimed!==true)return state('not_eligible_or_busy');
   try{
    if(!enabled()||now()-a.dispatchAt>30000||now()<a.dispatchAt||await store.checkDispatch(a.attemptId,i)!==true)throw Error('dispatch_locked');
    const current=review(await provider.snapshot(),expectedResellerId,now());
    if(JSON.stringify(current)!==JSON.stringify(r)||!enabled()||now()-a.dispatchAt>30000||await store.checkDispatch(a.attemptId,i)!==true||!enabled())throw Error('dispatch_changed');
    if(live&&(await store.authorizeDispatch(a.attemptId,i)!==true||!enabled()||now()-a.dispatchAt>30000))throw Error('dispatch_permit_denied');
    const created=lineCheck(await provider.create(r,login),a,login,now());
    const verified=lineCheck(await provider.line(created.lineId,login),a,login,now());
    if(verified.lineId!==created.lineId||verified.expiresAt!==created.expiresAt)throw Error('provider_result_changed');
    const account=await provider.account();
    if(account?.id!==a.resellerId||balance(account.credits).toString()!==a.balanceBefore)throw Error('zero_credit_mismatch');
    if(await store.markVerified(a.attemptId,i,verified)!==true)throw Error('provider_result_not_saved');
    return complete({...a,...verified,state:'provider_verified'},i);
   }catch{try{await store.markUncertain(a.attemptId,i);}catch{/* durable claim stays locked */}return state('reconciliation_required');}
  }catch{return state('unavailable');}
 };
}

// Fixture-only owner credential read. A future HTTP route must separately verify
// the session, owner, recent authentication and response cache policy. No route here.
export function createSelfServiceTrialCredentialReader(options={}){return createTrialCredentialReader(options,()=>fixtureEnabled(options.env||{}),false);}
export function createSelfServiceTrialPilotCredentialReader(options={}){return createTrialCredentialReader(options,()=>trialPilotEnabled(options.env||{}),true);}
export function createSelfServicePublicTrialCredentialReader(options={}){return createTrialCredentialReader(options,()=>publicFixtureEnabled(options.env||{}),false,true);}
function createTrialCredentialReader({auth,store,emailKey,loginKey,now=Date.now}={},enabled,live,publicCredentials=false){
 return async function read({accessToken,attemptId}={}){
  if(!enabled()||!Buffer.isBuffer(emailKey)||!Buffer.isBuffer(loginKey)||emailKey.length!==32||loginKey.length!==32||emailKey.equals(loginKey)||!uuid(attemptId)||typeof accessToken!=='string'||accessToken.length<8||accessToken.length>8192||/\s/.test(accessToken))return state('locked');
  try{
   const i=identity(await auth.getUser(accessToken),emailKey);if(!i||((live||publicCredentials)&&!uuid(i.sessionId)))return state('verified_email_required');
   const a=await store.readLogin(attemptId,i);if(!owned(a,i)||a.attemptId!==attemptId||a.state!=='credentials_ready'||!(Date.parse(a.expiresAt)>now()))return state('unavailable');
   const login=open(loginKey,a,publicCredentials);if(createHash('sha256').update(login.username).digest('hex')!==a.usernameHash)return state('unavailable');
   return state('credentials_ready',{expiresAt:a.expiresAt,connections:1,login});
  }catch{return state('unavailable');}
 };
}

