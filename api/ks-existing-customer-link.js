import {createClient} from '@supabase/supabase-js';
import {createExistingLinkHandler} from '../_server/ks-existing-link-handler.js';
import {createExistingLinkProvider,existingLinkEnabled,existingLinkReadEnvironment} from '../_server/ks-existing-link-provider.js';

const target='https://jvmaliylbifeboxavrox.supabase.co';
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
export const config={api:{bodyParser:{sizeLimit:'4kb'}}};
export const maxDuration=60;

export default async function existingCustomerLink(req,res){
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({code:'method_not_allowed'});}
  const env=process.env;
  const readEnv=existingLinkReadEnvironment(env);
  if(!existingLinkEnabled(readEnv)||env.VITE_SUPABASE_URL!==target||
      !env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return res.status(503).json({code:'unavailable'});
  try{
    const auth=createClient(target,env.VITE_SUPABASE_ANON_KEY,options);
    const admin=createClient(target,env.SUPABASE_SERVICE_ROLE_KEY,options);
    const call=async(name,args)=>{const {data,error}=await admin.rpc(name,args);if(error)throw Error('Existing verification unavailable');return data;};
    const handler=createExistingLinkHandler({
      enabled:()=>existingLinkEnabled(existingLinkReadEnvironment(env)),
      authenticate:async token=>{const {data,error}=await auth.auth.getUser(token);return error?null:data.user;},
      reserve:({actor,email,confirmedAt,username,fingerprint})=>call('ks_existing_link_begin',{p_actor:actor,p_email:email,p_confirmed_at:confirmedAt,p_username:username,p_fingerprint:fingerprint}),
      verify:(id,login)=>createExistingLinkProvider({env:readEnv}).verify(id,login),
      complete:({attemptId,actor,email,confirmedAt,username,lineId,expiresAt,connections})=>call('ks_existing_link_complete',{p_attempt:attemptId,p_actor:actor,p_email:email,p_confirmed_at:confirmedAt,p_username:username,p_line:lineId,p_expires:expiresAt,p_connections:connections}),
      fail:({attemptId,actor,outcome})=>call('ks_existing_link_fail',{p_attempt:attemptId,p_actor:actor,p_outcome:outcome})
    });
    const result=await handler({method:req.method,headers:req.headers,body:req.body});
    return res.status(result.status).json(result.body);
  }catch{return res.status(503).json({code:'unavailable'});}
  finally{if(req.body&&typeof req.body==='object'&&'password' in req.body)req.body.password='';}
}
