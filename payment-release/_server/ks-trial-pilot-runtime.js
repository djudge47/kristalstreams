import pg from 'pg';
import {createClient} from '@supabase/supabase-js';
import {createHmac} from 'node:crypto';
import {trialPilotEnabled,createSelfServiceTrialPilot,createSelfServiceTrialPilotCredentialReader} from './ks-self-service-trial-candidate.js';
import {createTrialLiveProvider} from './ks-trial-live-provider.js';
import {withTrialWorker,probeTrialWorker} from './ks-trial-worker-connection.js';
import {createTrialConfirmationTransport} from './ks-trial-confirmation-transport.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
const origins=['https://www.kristalstream.com','https://kristalstream.com'];
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
function keys(env){if(!/^[a-f0-9]{64}$/i.test(env.KS_TRIAL_EMAIL_HMAC_KEY||'')||! /^[a-f0-9]{64}$/i.test(env.KS_TRIAL_LOGIN_KEY||''))throw Error('trial_keys_locked');const emailKey=Buffer.from(env.KS_TRIAL_EMAIL_HMAC_KEY,'hex'),loginKey=Buffer.from(env.KS_TRIAL_LOGIN_KEY,'hex');if(emailKey.equals(loginKey))throw Error('trial_keys_locked');return {emailKey,loginKey};}
function boundIdentity(u,emailKey){const email=u.email.trim().toLowerCase();return {ownerId:u.id,email,confirmedAt:u.email_confirmed_at,sessionId:u.sessionId,emailHash:createHmac('sha256',emailKey).update('ks-trial-email-v1\0'+email).digest('hex')};}
export async function trialConnect(options){const client=new pg.Client(options);try{await client.connect();return client;}catch{await client.end().catch(()=>{});throw Error('trial_connection_failed');}}
function getAuth(env){if(env.VITE_SUPABASE_URL!==target||!env.VITE_SUPABASE_ANON_KEY)throw Error('trial_auth_locked');return createClient(target,env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;}
const status=a=>a?.state==='credentials_ready'&&Date.parse(a.expiresAt)>Date.now()?{state:'credentials_ready',expiresAt:a.expiresAt,connections:1,attemptId:a.attemptId}:a?.state==='credentials_ready'?{state:'trial_expired'}:a?.state==='provider_verified'?{state:'completion_pending'}:a?.state==='dispatching'||a?.state==='reconciliation_required'?{state:'reconciliation_required'}:{state:'unavailable'};
export function createTrialPilotHandler({env=process.env,authFactory=getAuth,connect=trialConnect,worker=withTrialWorker,probe=probeTrialWorker,providerFactory=createTrialLiveProvider,emailFactory=createTrialConfirmationTransport}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Authorization');res.setHeader('X-Content-Type-Options','nosniff');
  const reply=(code,body)=>res.status(code).json(body);
  if(env.VERCEL_ENV!=='production'||(!trialPilotEnabled(env)&&req.body?.action!=='readiness'))return reply(404,{state:'locked'});
  if(req.method!=='POST')return reply(405,{state:'method_denied'});
  if(!origins.includes(req.headers?.origin)||! /^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(403,{state:'unavailable'});
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&/^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1];if(!token)return reply(401,{state:'sign_in_required'});
  const body=req.body,action=body?.action;
  if(!body||typeof body!=='object'||Array.isArray(body)||!['status','start','credentials','notify','readiness'].includes(action)||(['credentials','notify'].includes(action)?Object.keys(body).sort().join(',')!=='action,attemptId'||!uuid(body.attemptId):Object.keys(body).join(',')!=='action'))return reply(400,{state:'invalid_request'});
  try{
   const auth=authFactory(env);
   if(action==='readiness')return reply(200,await probe({env,auth,token,connect}));
   const k=keys(env);
   return await worker({env,auth,token,connect},async({store,auth:verifiedAuth,identity})=>{
    const i=boundIdentity(identity,k.emailKey),opts={env,store,auth:verifiedAuth,...k};
    const notify=async(attemptId)=>{
     if(env.KS_TRIAL_EMAIL_ENABLED!=='true')return 'pending';
     try{const prepared=await store.prepareEmail(attemptId,i);if(!prepared)return 'not_pending';const receipt=await emailFactory({env})(prepared);return await store.finishEmail(attemptId,i,receipt.providerMessageId)===true?'accepted':'pending';}catch{return 'pending';}
    };
    if(action==='status'){
     const result=await store.inspect(i);
     return reply(200,result?.state==='existing'?status(result.attempt):{state:result?.state==='eligible'?'eligible':'unavailable'});
    }
    if(action==='credentials')return reply(200,await createSelfServiceTrialPilotCredentialReader(opts)({accessToken:token,attemptId:body.attemptId}));
    if(action==='notify')return reply(200,{state:'notification',email:await notify(body.attemptId)});
    if(env.KS_TRIAL_PROVIDER_WRITE_ENABLED!=='true'||! /^[1-9]\d{0,14}$/.test(env.KS_TRIAL_RESELLER_ID||''))return reply(503,{state:'locked'});
    const result=await createSelfServiceTrialPilot({...opts,provider:providerFactory({env}),expectedResellerId:env.KS_TRIAL_RESELLER_ID})({accessToken:token});
    if(result.state==='credentials_ready')return reply(200,{...result,email:await notify(result.attemptId)});
    return reply(200,result);
   });
  }catch{return reply(404,{state:'unavailable'});}
 };
}
