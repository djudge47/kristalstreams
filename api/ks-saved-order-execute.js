import {completeVerifiedOrder} from '../review-only/step12f/ks-execution-db.js';
import {readVerifiedTokenClaims} from '../_server/ks-private-worker-transport.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Authorization');res.setHeader('X-Content-Type-Options','nosniff');
 const fail=(status,state)=>res.status(status).json({state,providerRequestAttempted:false,mayDispatch:false});
 if(process.env.VERCEL_ENV!=='preview')return fail(404,'unavailable');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return fail(405,'method_not_allowed');}
 if(req.headers?.origin!=='https://'+process.env.VERCEL_URL||req.headers?.host!==process.env.VERCEL_URL||!/^application\/json(?:;|$)/i.test(req.headers?.['content-type']||''))return fail(403,'origin_required');
 if(process.env.KS_SAVED_EXECUTION_ARMED!=='locked-after-provider-verified'||!process.env.KS_SAVED_COMPLETION_BINDING)return fail(423,'completion_locked');
 if(!req.body||Object.keys(req.body).join(',')!=='confirmation'||req.body.confirmation!=='COMPLETE VERIFIED ACCOUNT')return fail(400,'completion_confirmation_required');
 const auth=req.headers?.authorization;
 if(typeof auth!=='string'||auth.length>10000||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))return fail(401,'administrator_required');
 try{
  if(process.env.VITE_SUPABASE_URL!==target||!process.env.VITE_SUPABASE_ANON_KEY)return fail(503,'auth_configuration_unavailable');
  const userResponse=await fetch(target+'/auth/v1/user',{headers:{apikey:process.env.VITE_SUPABASE_ANON_KEY,Authorization:auth},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!userResponse.ok)return fail(403,'administrator_required');
  const user=await userResponse.json(),claims=readVerifiedTokenClaims(auth.slice(7));
  if(user.id!==claims.sub||String(user.email||'').trim().toLowerCase()!=='djudge47@gmail.com'||!user.email_confirmed_at||user.is_anonymous===true)return fail(403,'administrator_required');
  const result=await completeVerifiedOrder({claims});
  return res.status(200).json(result);
 }catch{return fail(409,'completion_pending');}
}
