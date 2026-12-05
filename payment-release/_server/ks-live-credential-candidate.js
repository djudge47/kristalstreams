import {createHash} from 'node:crypto';
import {openStreamingLogin} from './ks-live-login-envelope.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const sid=v=>typeof v==='string'&&v.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
// Unregistered simulation candidate. Production cannot invoke it.
// No direct client table access, write RPC, provider calls or credential logging.
export function createLiveCredentialCandidate({createClient,env={},now=Date.now}={}){
 return async (req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Authorization');res.setHeader('Pragma','no-cache');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  const fail=(code)=>res.status(code).json({error:'Streaming login unavailable.'});
  if(env.VERCEL_ENV!=='preview'||env.KS_LIVE_CREDENTIAL_SIMULATION!=='true')return fail(404);
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return fail(405);}
  const reveal=req.method==='POST', source=reveal?req.body:req.query;
  if(!source||Object.keys(source).length!==1||!sid(source.sessionId))return fail(400);
  const token=typeof req.headers?.authorization==='string'&&/^Bearer ([^\s]+)$/i.exec(req.headers.authorization)?.[1];
  if(!token)return fail(401);
  if(!env.VITE_SUPABASE_URL||!env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return fail(503);
  if(reveal&&(!['https://kristalstream.com','https://www.kristalstream.com'].includes(req.headers?.origin)||req.headers?.['content-type']?.split(';')[0].trim()!=='application/json'))return fail(403);
  try{
   const options={auth:{persistSession:false,autoRefreshToken:false}};
   const auth=createClient(env.VITE_SUPABASE_URL,env.VITE_SUPABASE_ANON_KEY,options);
   const {data,error}=await auth.auth.getUser(token),u=data?.user;
   if(error||!uuid(u?.id))return fail(401);
   if(u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||typeof u.email!=='string'||!u.email.trim())return fail(403);
   const admin=createClient(env.VITE_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,options);
   const {data:r,error:readError}=await admin.rpc('ks_read_live_streaming_login',{p_user_id:u.id,p_session:source.sessionId,p_reveal:reveal});
   if(readError)throw Error('credential_read_failed');
   if(r===null)return fail(404);
   if(r?.accountId!==u.id||r.reference!==source.sessionId||!uuid(r.attemptId)||r.state!=='credentials_ready'||!Number.isFinite(Date.parse(r.expiresAt))||Date.parse(r.expiresAt)<=now()||r.email!==u.email.trim().toLowerCase()||Date.parse(r.confirmedAt)!==Date.parse(u.email_confirmed_at)||!/^[a-f0-9]{64}$/.test(r.usernameHash||''))throw Error('credential_binding_mismatch');
   const output={accountId:u.id,reference:r.reference,expiresAt:r.expiresAt,ready:true};
   if(!reveal){if(Object.hasOwn(r,'envelope'))throw Error('unexpected_envelope');return res.status(200).json(output);}
   const login=openStreamingLogin(r.envelope,{environment:'production',ownerId:u.id,sessionId:r.reference,attemptId:r.attemptId},env);
   if(hash(login.username)!==r.usernameHash)throw Error('credential_username_mismatch');
   return res.status(200).json({...output,login});
  }catch{return fail(503);}
 };
}
