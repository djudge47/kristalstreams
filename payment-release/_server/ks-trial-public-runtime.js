import {createClient} from '@supabase/supabase-js';
import {createHmac} from 'node:crypto';
import {publicTrialRuntimeEnabled,publicTrialActivationEnabled,createSelfServicePublicTrialLive,createSelfServicePublicTrialLiveCredentialReader} from './ks-self-service-trial-candidate.js';
import {createPublicTrialLiveProvider} from './ks-trial-live-provider.js';
import {withPublicTrialWorker} from './ks-trial-worker-connection.js';
import {createPublicTrialConfirmationTransport} from './ks-trial-confirmation-transport.js';
import {trialConnect} from './ks-trial-pilot-runtime.js';
import {parseStreamingCredentialChoice} from '../../_shared/ks-streaming-credential-choice.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
const origins=['https://www.kristalstream.com','https://kristalstream.com'];
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
function keys(env){if(!/^[a-f0-9]{64}$/i.test(env.KS_TRIAL_EMAIL_HMAC_KEY||'')||! /^[a-f0-9]{64}$/i.test(env.KS_TRIAL_LOGIN_KEY||''))throw Error('trial_keys_locked');const emailKey=Buffer.from(env.KS_TRIAL_EMAIL_HMAC_KEY,'hex'),loginKey=Buffer.from(env.KS_TRIAL_LOGIN_KEY,'hex');if(emailKey.equals(loginKey))throw Error('trial_keys_locked');return {emailKey,loginKey};}
function boundIdentity(u,emailKey){const email=u.email.trim().toLowerCase();return {ownerId:u.id,email,confirmedAt:u.email_confirmed_at,sessionId:u.sessionId,emailHash:createHmac('sha256',emailKey).update('ks-trial-email-v1\0'+email).digest('hex')};}
function getAuth(env){if(env.VITE_SUPABASE_URL!==target||!env.VITE_SUPABASE_ANON_KEY)throw Error('trial_auth_locked');return createClient(target,env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;}
const status=(a,now)=>a?.state==='credentials_ready'&&Date.parse(a.expiresAt)>now()?{state:'credentials_ready',expiresAt:a.expiresAt,connections:1,attemptId:a.attemptId}:a?.state==='credentials_ready'?{state:'trial_expired'}:a?.state==='provider_verified'?{state:'completion_pending'}:a?.state==='dispatching'||a?.state==='reconciliation_required'?{state:'reconciliation_required'}:{state:'unavailable'};
export function createTrialPublicHandler({env=process.env,authFactory=getAuth,connect=trialConnect,worker=withPublicTrialWorker,providerFactory=createPublicTrialLiveProvider,emailFactory=createPublicTrialConfirmationTransport,now=Date.now}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Authorization');res.setHeader('X-Content-Type-Options','nosniff');
  const reply=(code,body)=>res.status(code).json(body);
  if(!publicTrialRuntimeEnabled(env))return reply(404,{state:'locked'});
  if(req.method!=='POST')return reply(405,{state:'method_denied'});
  if(!origins.includes(req.headers?.origin)||! /^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(403,{state:'unavailable'});
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&/^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1];if(!token)return reply(401,{state:'sign_in_required'});
  const body=req.body,action=body?.action;
  if(!body||typeof body!=='object'||Array.isArray(body)||!['status','start','resume','credentials','notify'].includes(action))return reply(400,{state:'invalid_request'});
  const shape=Object.keys(body).sort().join(',');
  if(['credentials','notify'].includes(action)?shape!=='action,attemptId'||!uuid(body.attemptId):action==='start'?shape!=='action,credentialChoice':shape!=='action')return reply(400,{state:'invalid_request'});
  if(action==='start'&&!parseStreamingCredentialChoice(body.credentialChoice).ok)return reply(400,{state:'invalid_credentials'});
  try{
   const auth=authFactory(env),k=keys(env);
   return await worker({env,auth,token,connect,now},async({store,auth:verifiedAuth,identity,readiness})=>{
    const i=boundIdentity(identity,k.emailKey),opts={env,store,auth:verifiedAuth,now,...k};
    const accepted=async a=>{try{return await store.notificationStatus(a,i)==='accepted'?'accepted':'pending';}catch{return 'pending';}};
    const notify=async attemptId=>{
     if(env.KS_PUBLIC_TRIAL_EMAIL_ENABLED!=='true'||readiness.emailEnabled!==true)return 'pending';
     try{
      const prior=await store.notificationStatus(attemptId,i);if(prior==='accepted')return 'accepted';if(prior!=='pending')return 'pending';
      const prepared=await store.prepareEmail(attemptId,i);if(!prepared||prepared.attemptId!==attemptId||prepared.recipient!==i.email)return 'pending';
      const receipt=await emailFactory({env,now})(prepared);
      return await store.finishEmail(attemptId,i,receipt.providerMessageId)===true?'accepted':'pending';
     }catch{return 'pending';}
    };
    if(action==='status'){
     const result=await store.inspect(i);
     if(result?.state==='existing'){
      const s=status(result.attempt,now);
      return reply(200,s.state==='credentials_ready'?{...s,email:await accepted(s.attemptId)}:s);
     }
     return reply(200,{state:result?.state==='eligible'&&readiness.activationEnabled===true&&publicTrialActivationEnabled(env)?'eligible':'unavailable'});
    }
    if(action==='credentials'){
     if(identity.recentAuth!==true)return reply(403,{state:'reauth_required'});
     return reply(200,await createSelfServicePublicTrialLiveCredentialReader(opts)({accessToken:token,attemptId:body.attemptId}));
    }
    if(action==='notify')return reply(200,{state:'notification',email:await notify(body.attemptId)});
    if(!publicTrialActivationEnabled(env)||readiness.activationEnabled!==true||readiness.emailEnabled!==true||env.KS_PUBLIC_TRIAL_EMAIL_ENABLED!=='true'||! /^[1-9]\d{0,14}$/.test(env.KS_TRIAL_RESELLER_ID||''))return reply(503,{state:'locked'});
    if(identity.recentAuth!==true)return reply(403,{state:'reauth_required'});
    // "Resume" cannot begin a new activation. It is only for an already
    // verified provider line with an incomplete local transaction.
    if(action==='resume'){const existing=await store.inspect(i);if(existing?.state!=='existing'||existing.attempt?.state!=='provider_verified')return reply(200,{state:'unavailable'});}
    const result=await createSelfServicePublicTrialLive({...opts,provider:providerFactory({env,now}),expectedResellerId:env.KS_TRIAL_RESELLER_ID})({accessToken:token,...(action==='start'?{credentialChoice:body.credentialChoice}:{})});
    if(result.state==='credentials_ready')return reply(200,{...result,email:await notify(result.attemptId)});
    return reply(200,result);
   });
  }catch{return reply(404,{state:'unavailable'});}
 };
}
