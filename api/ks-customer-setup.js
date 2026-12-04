import {createClient} from '@supabase/supabase-js';
import {createCustomerSetupHandler} from '../_server/ks-customer-setup.js';
import {createStreamingLoginHandler} from '../_server/ks-streaming-login.js';
const target='https://jvmaliylbifeboxavrox.supabase.co';
const owner='8406dc70-5e46-4202-ada6-05dd2a77aa59';
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const status=createCustomerSetupHandler({createClient});
const availability=createStreamingLoginHandler({createClient});
const reveal=createStreamingLoginHandler({createClient,reveal:true});
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Authorization');res.setHeader('Pragma','no-cache');res.setHeader('X-Content-Type-Options','nosniff');
 const fail=(code,error)=>res.status(code).json({error});
 if(process.env.VERCEL_ENV!=='preview')return fail(404,'Unavailable.');
 if(process.env.VITE_SUPABASE_URL!==target||!process.env.VITE_SUPABASE_ANON_KEY||!process.env.SUPABASE_SERVICE_ROLE_KEY)return fail(503,'Customer access is unavailable.');
 const view=req.query?.view;
 if(view!==undefined&&view!=='login-availability'&&view!=='streaming-login')return fail(404,'Unavailable in this Preview.');
 const method=view==='streaming-login'?'POST':'GET';
 if(req.method!==method){res.setHeader('Allow',method);return fail(405,'Method not allowed.');}
 const allowed=[process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL].filter(Boolean).map(x=>'https://'+x);
 if(req.headers?.origin&&!allowed.includes(req.headers.origin))return fail(403,'Origin unavailable.');
 if(method==='POST'&&(!allowed.includes(req.headers?.origin)||!/^application\/json(?:;|$)/i.test(req.headers?.['content-type']||'')))return fail(403,'Origin unavailable.');
 const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<10000&&/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.authorization)?.[1];
 if(!token)return fail(401,'Please sign in.');
 try{
  const auth=createClient(target,process.env.VITE_SUPABASE_ANON_KEY,opts);
  const {data,error}=await auth.auth.getUser(token);const user=data?.user;
  if(error||!user||user.id!==owner||!user.email_confirmed_at||user.is_anonymous)return fail(403,'This customer access Preview is restricted to the verified test customer.');
  return view==='streaming-login'?await reveal(req,res):view==='login-availability'?await availability(req,res):await status(req,res);
 }catch{return fail(503,'Customer access could not be checked.');}
}
