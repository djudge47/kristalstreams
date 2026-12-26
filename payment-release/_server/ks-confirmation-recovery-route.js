import {recoveryIntegrationEnabled} from './ks-confirmation-recovery-preview.js';
import {runConfirmationRecoveryCandidate} from './ks-confirmation-recovery-integration.js';
const ref=/^cs_live_[A-Za-z0-9]{1,180}$/;
const digest=/^[a-f0-9]{64}$/;
const target='https://jvmaliylbifeboxavrox.supabase.co';
export function recoveryRouteEnabled(env,now=Date.now){
 const end=Date.parse(env.KS_CONFIRMATION_RECOVERY_UNTIL||'');
 return recoveryIntegrationEnabled(env)&&env.KS_LIVE_RUNTIME_ENABLED==='true'&&
 env.KS_CONFIRMATION_RECOVERY_ROUTE_ENABLED==='true'&&ref.test(env.KS_CONFIRMATION_RECOVERY_SESSION_ID||'')&&
 Number.isFinite(end)&&end>now()&&end<=now()+2*3600000;
}
export function recoveryBodyValid(b){
 if(!b||typeof b!=='object'||Array.isArray(b))return false;
 const fields=Object.keys(b).sort().join(',');
 if(b.operation==='inspect')return fields==='operation';
 if(!['approve','send'].includes(b.operation)||fields!=='confirmation,operation,reviewDigest'||
 typeof b.reviewDigest!=='string'||!digest.test(b.reviewDigest))return false;
 return b.confirmation===(b.operation==='approve'?'REVIEWED ORIGINAL EMAIL':'SEND ONE CONFIRMATION');
}
export function createRecoveryOperatorRoute({env=process.env,dependencies,run=runConfirmationRecoveryCandidate,now=Date.now}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Vary','Authorization, X-KS-Confirmation-Recovery');
  const reply=(code,value)=>res.status(code).json(value);
  if(!recoveryRouteEnabled(env,now))return reply(503,{status:'locked'});
  if(req.method!=='POST')return reply(405,{status:'requires_review'});
  if(req.headers?.['x-ks-confirmation-recovery']!=='1'||req.headers?.origin!=='https://www.kristalstream.com'||
    !/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(403,{status:'requires_review'});
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&
    /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.authorization)?.[1];
  if(!token)return reply(401,{status:'requires_review'});
  if(!recoveryBodyValid(req.body))return reply(400,{status:'requires_review'});
  try{
   const {operation,reviewDigest}=req.body;
   // Gate remains time-limited throughout each operation, including the transport.
   const gatedEnv=new Proxy(env,{get(object,key){if(key==='KS_CONFIRMATION_RECOVERY_ENABLED'&&!recoveryRouteEnabled(object,now))return 'false';return object[key];}});
   const deps=await dependencies(env);
   const result=await run({...deps,env:gatedEnv,token,operation,sessionId:env.KS_CONFIRMATION_RECOVERY_SESSION_ID,
    reviewDigest,evidence:operation==='approve'?'reviewed_no_acceptance_found':undefined,now});
   if(operation==='inspect'&&result?.status==='review_required'&&digest.test(result.reviewDigest||'')&&
      Number.isSafeInteger(result.amountCents)&&result.amountCents>0&&typeof result.tier==='string'&&/^[A-Za-z0-9 -]{1,32}$/.test(result.tier)&&
      Number.isSafeInteger(result.connections)&&result.connections>=1&&result.connections<=5&&Number.isFinite(Date.parse(result.expiresAt))){
    return reply(200,{status:'review_required',reviewDigest:result.reviewDigest,amountCents:result.amountCents,
      tier:result.tier,connections:result.connections,expiresAt:result.expiresAt});
   }
   const allowed=operation==='approve'?['approved']:operation==='send'?['accepted']:[];
   return reply(200,{status:allowed.includes(result?.status)?result.status:'requires_review'});
  }catch{return reply(503,{status:'requires_review'});}
 };
}
// Hosted using the existing API function. A missing marker must preserve its original behavior.
export function combineOperatorHandlers(legacy,recovery){
 return (req,res)=>req.headers?.['x-ks-confirmation-recovery']===undefined?legacy(req,res):recovery(req,res);
}
// No service-role key and no provider access. Load dependencies only after request gates.
export async function recoveryDependencies(env){
 if(env.VITE_SUPABASE_URL!==target||!env.VITE_SUPABASE_ANON_KEY||!/^(sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''))throw Error('recovery_configuration_locked');
 const [{createClient},{default:Stripe},{default:pg}]=await Promise.all([import('@supabase/supabase-js'),import('stripe'),import('pg')]);
 const auth=createClient(target,env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
 const stripe=new Stripe(env.STRIPE_SECRET_KEY,{timeout:15000,maxNetworkRetries:0});
 return {auth,payments:{retrieve:(...a)=>stripe.checkout.sessions.retrieve(...a)},connect:async options=>{
  const client=new pg.Client(options);try{await client.connect();return client;}catch{await client.end().catch(()=>{});throw Error('recovery_connection_failed');}
 }};
}
