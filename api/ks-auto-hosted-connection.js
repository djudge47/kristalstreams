import pg from 'pg';
import {createHash,timingSafeEqual} from 'node:crypto';
// This module is a read-only hosted diagnostic, never a worker runtime.
// It has no dependency on payment, provider, email, or fulfillment adapters.
const role='ks_auto_order_worker';
const sha=s=>createHash('sha256').update(s).digest();
export function createHostedConnectionCheck({env=process.env,connect=async options=>{const c=new pg.Client(options);try{await c.connect();return c;}catch(e){await c.end().catch(()=>{});throw e;}}}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  const reply=(n,body)=>res.status(n).json(body);
  if(env.VERCEL_ENV!=='preview'||env.KS_AUTO_EXECUTION_CANDIDATE||env.KS_AUTO_SCHEDULE_CANDIDATE)return reply(404,{state:'locked'});
  if(req.method!=='GET')return reply(405,{state:'method_denied'});
  const token=String(env.KS_AUTO_DIAGNOSTIC_TOKEN||'').trim(),auth=req.headers?.authorization;
  if(!/^[a-f0-9]{64}$/.test(token)||typeof auth!=='string'||auth.length!==71||!timingSafeEqual(sha(auth),sha('Bearer '+token)))return reply(401,{state:'denied'});
  const password=String(env.KS_AUTO_DIAGNOSTIC_DB_PASSWORD||'').trim();
  const ca=Buffer.from(String(env.KS_AUTO_DIAGNOSTIC_CA_B64||'').trim(),'base64').toString('utf8');
  if(!/^[a-f0-9]{96}$/.test(password)||!ca.includes('-----BEGIN CERTIFICATE-----'))return reply(503,{state:'configuration_locked'});
  let c;
  try{
   c=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:10000,query_timeout:8000,application_name:'ks-auto-hosted-readonly'});
   if(c.connection?.stream?.encrypted!==true||c.connection?.stream?.authorized!==true)throw Error('tls');
   await c.query('begin read only');
   const {rows:[v]}=await c.query("select current_user=$1 as identity,session_user=$1 as session_identity,current_database()='postgres' as database,current_setting('transaction_read_only')='on' as read_only,not has_schema_privilege(current_user,'ks_auto_execution_gateway','USAGE,CREATE') as gateway_locked,not has_table_privilege(current_user,'public.ks_live_provisioning_attempts','SELECT,INSERT,UPDATE,DELETE') as attempts_denied,not has_table_privilege(current_user,'public.ks_payment_receipts','SELECT,INSERT,UPDATE,DELETE') as receipts_denied",[role]);
   await c.query('rollback');
   if(!v||Object.values(v).length!==7||Object.values(v).some(x=>x!==true))throw Error('identity_or_privilege');
   return reply(200,{state:'verified',tls:true,identity:true,readOnly:true,gatewayLocked:true,directTablesDenied:true,databaseWrites:0,providerWrites:0,paymentWrites:0,emailWrites:0});
  }catch{return reply(503,{state:'connection_requires_review'});}
  finally{if(c)await c.end().catch(()=>{});}
 };
}
export default createHostedConnectionCheck();
