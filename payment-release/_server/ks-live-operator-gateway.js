import {liveExecutionEnabled} from './ks-live-worker-contract.js';
import {createInternalLiveExecution} from './ks-live-operator-service.js';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const issuer='https://jvmaliylbifeboxavrox.supabase.co/auth/v1';
const emailOps=new Set(['ks_prepare_verified_live_confirmation','ks_finish_live_confirmation']);
const allowed=new Set(['ks_reserve_live_provisioning','ks_load_live_provisioning','ks_begin_live_provisioning','ks_verify_live_provisioning','ks_uncertain_live_provisioning','ks_commit_live_paid_setup']);
// Validate the exact bearer with the trusted Auth server BEFORE using its claims.
export async function verifyLiveOperatorSession({env,auth,token,now=Date.now}){
 if(!liveExecutionEnabled(env)||!uuid(env.KS_LIVE_OPERATOR_ID)||typeof token!=='string'||token.length>8192||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('operator_session_denied');
 const {data,error}=await auth.getUser(token),u=data?.user;
 if(error||u?.id!==env.KS_LIVE_OPERATOR_ID||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||(u.banned_until&&Date.parse(u.banned_until)>now()))throw Error('operator_session_denied');
 const p=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8')),t=Math.floor(now()/1000);
 if(p.sub!==u.id||p.iss!==issuer||p.aud!=='authenticated'||p.role!=='authenticated'||!uuid(p.session_id)||!Number.isSafeInteger(p.exp)||p.exp<=t||p.exp>t+7200)throw Error('operator_session_denied');
 return {actor:u.id,session:p.session_id,exp:p.exp};
}
// One request-scoped TLS connection. Static parameterized gateway invocation;
// no retry, generic SQL interface, or access to customer tables.
export async function withLiveOperatorWorker({env={},admin,token,connect,now=Date.now},action){
 if(!liveExecutionEnabled(env)||typeof connect!=='function'||typeof action!=='function')throw Error('live_worker_locked');
 const identity=await verifyLiveOperatorSession({env,auth:admin.auth,token,now});
 const ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8'),password=env.KS_LIVE_WORKER_DB_PASSWORD;
 if(!ca.includes('-----BEGIN CERTIFICATE-----')||typeof password!=='string'||password.length<32)throw Error('worker_connection_locked');
 let client,closed=false,failed=false;
 try{
  client=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_live_order_worker.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-live-operator'});
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('worker_tls_required');
  const {rows:[v]}=await client.query("select current_user as role,session_user as session_role,current_database() as db");
  if(v?.role!=='ks_live_order_worker'||v.session_role!=='ks_live_order_worker'||v.db!=='postgres')throw Error('worker_identity_required');
  const workerClient={async rpc(name,args){
   if(closed||failed||!liveExecutionEnabled(env)||Math.floor(now()/1000)>=identity.exp||(!allowed.has(name)&&!emailOps.has(name))||!args||Array.isArray(args)||typeof args!=='object')return {error:true};
   try{
    const payload=JSON.stringify(args);if(Buffer.byteLength(payload)>18000)throw Error();
    // Revalidate session on every gateway operation; DB also checks auth.sessions.
    const i=await verifyLiveOperatorSession({env,auth:admin.auth,token,now});
    if(i.actor!==identity.actor||i.session!==identity.session||i.exp!==identity.exp)throw Error();
    if(emailOps.has(name)&&env.KS_LIVE_EMAIL_ENABLED!=='true')throw Error();
    const sql=emailOps.has(name)?'select ks_live_execution_gateway.notify($1::uuid,$2::uuid,$3::bigint,$4::text,$5::jsonb) as result':'select ks_live_execution_gateway.invoke($1::uuid,$2::uuid,$3::bigint,$4::text,$5::jsonb) as result';
    const {rows:[r]}=await client.query(sql,[i.actor,i.session,i.exp,name,payload]);
    if(!r||!Object.hasOwn(r,'result'))throw Error();
    return {data:r.result};
   }catch{failed=true;return {error:true};}
  }};
  // action is internal code only; never expose raw client or arbitrary operations.
  return await action(workerClient,identity);
 }finally{closed=true;if(client)await client.end().catch(()=>{});}
}
// Actual node-postgres factory is injected at runtime once pg is packaged.
// No API registration or scheduler in this candidate.
export async function runLiveOperatorRequest({env=process.env,admin,accessToken,connect,operation,args}){
 if(!['reserve','inspect','approve','execute'].includes(operation)||!args||typeof args!=='object'||Array.isArray(args)||Object.hasOwn(args,'accessToken'))throw Error('operator_operation_denied');
 return withLiveOperatorWorker({env,admin,token:accessToken,connect},async workerClient=>{
  const service=createInternalLiveExecution({env,admin,workerClient});
  return service[operation]({...args,accessToken});
 });
}
