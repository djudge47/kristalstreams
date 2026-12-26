// Candidate only. No API registration, scheduler, production grant or secret configuration.
import { recoveryIntegrationEnabled, createConfirmationRecoveryIntegration, recoveryReviewDigest } from './ks-confirmation-recovery-preview.js';

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SESSION=/^cs_live_[A-Za-z0-9]{1,180}$/;
const issuer='https://jvmaliylbifeboxavrox.supabase.co/auth/v1';
const statements=Object.freeze({
 read:'select ks_confirmation_recovery.read_order($1::uuid,$2::uuid,$3::bigint,$4::text) as v',
 approve:'select ks_confirmation_recovery.approve_order($1::uuid,$2::uuid,$3::bigint,$4::text,$5::jsonb,$6::text,$7::text) as v',
 claim:'select ks_confirmation_recovery.claim_order($1::uuid,$2::uuid,$3::bigint,$4::text,$5::text) as v',
 finish:'select ks_confirmation_recovery.finish_order($1::uuid,$2::uuid,$3::bigint,$4::text,$5::uuid,$6::text) as v',
 uncertain:'select ks_confirmation_recovery.uncertain_order($1::uuid,$2::uuid,$3::bigint,$4::text,$5::uuid) as v'
});

export async function verifyRecoveryOperator({env,auth,token,now=Date.now}) {
 if(!recoveryIntegrationEnabled(env)||!UUID.test(env.KS_CONFIRMATION_RECOVERY_OPERATOR_ID||'')||
 typeof token!=='string'||token.length>8192||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('operator_denied');
 const {data,error}=await auth.getUser(token),u=data?.user;
 if(error||u?.id!==env.KS_CONFIRMATION_RECOVERY_OPERATOR_ID||u.is_anonymous!==false||
 !Number.isFinite(Date.parse(u.email_confirmed_at))||(u.banned_until&&Date.parse(u.banned_until)>now()))throw Error('operator_denied');
 const p=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8')),t=Math.floor(now()/1000);
 if(p.sub!==u.id||p.iss!==issuer||p.aud!=='authenticated'||p.role!=='authenticated'||
 !UUID.test(p.session_id||'')||!Number.isSafeInteger(p.exp)||p.exp<=t||p.exp>t+7200)throw Error('operator_denied');
 return {actor:u.id,session:p.session_id,exp:p.exp};
}

// Only fixed parameterized calls; the caller must supply a mutually trusted auth context.
export function createRecoveryGatewayStore({client,identity,revalidate}) {
 const call=async(op,ref,...args)=>{
  if(!SESSION.test(ref||''))throw Error('invalid_reference');
  const i=await revalidate();
  if(i.actor!==identity.actor||i.session!==identity.session||i.exp!==identity.exp)throw Error('operator_changed');
  const {rows:[r]}=await client.query(statements[op],[i.actor,i.session,i.exp,ref,...args]);
  if(!r||!Object.hasOwn(r,'v'))throw Error('gateway_result_missing');
  return r.v;
 };
 return Object.freeze({
  read:ref=>call('read',ref),
  approve:async(ref,expected,reviewDigest,evidence)=>{
   if(evidence!=='reviewed_no_acceptance_found'||recoveryReviewDigest(expected)!==reviewDigest)return false;
   return call('approve',ref,JSON.stringify(expected),reviewDigest,evidence);
  },
  claim:(ref,digest)=>call('claim',ref,digest),
  finish:(ref,id,receipt)=>call('finish',ref,id,receipt),
  uncertain:(ref,id)=>call('uncertain',ref,id)
 });
}

// No generic mail API: canonical fixed sender, dashboard-only body, exactly one recipient, one key.
export function createRecoveryResendTransport({env,fetchImpl=fetch}) {
 return {async send({payload,idempotencyKey}){
  if(!recoveryIntegrationEnabled(env)||!/^re_[A-Za-z0-9_-]{12,256}$/.test(env.KS_LIVE_RESEND_API_KEY||'')||
  !/^ks-confirmation-recovery\/v1\/cs_live_[A-Za-z0-9]{1,180}$/.test(idempotencyKey||'')||
  !payload||Object.keys(payload).sort().join(',')!=='from,subject,text,to'||
  payload.from!=='Kristal Streams <noreply@kristalstream.com>'||payload.subject!=='Your Kristal Streams service is ready'||
  !Array.isArray(payload.to)||payload.to.length!==1||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.to[0]||'')||
  typeof payload.text!=='string'||payload.text.length>2048||!payload.text.includes('https://www.kristalstream.com/dashboard'))throw Error('transport_locked');
  const response=await fetchImpl('https://api.resend.com/emails',{method:'POST',redirect:'error',
   headers:{Authorization:'Bearer '+env.KS_LIVE_RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':idempotencyKey},
   body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('acceptance_uncertain');}
  const v=await response.json();
  if(typeof v?.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(v.id))throw Error('acceptance_uncertain');
  return {id:v.id};
 }};
}

// Server-only entrypoint, no route. All secrets must be injected in a separately approved release.
export async function runConfirmationRecoveryCandidate({env={},auth,token,connect,payments,operation,sessionId,reviewDigest,evidence,fetchImpl,now=Date.now}) {
 if(!recoveryIntegrationEnabled(env)||!SESSION.test(sessionId||'')||!['inspect','approve','send'].includes(operation))return {status:'locked'};
 let client;
 try {
  const revalidate=()=>verifyRecoveryOperator({env,auth,token,now}),identity=await revalidate();
  // Same fixed Supabase pooler and trusted CA as the existing production worker; never reuse its password.
  const ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8'),password=env.KS_CONFIRMATION_RECOVERY_DB_PASSWORD;
  if(!ca.includes('-----BEGIN CERTIFICATE-----')||typeof password!=='string'||password.length<32)throw Error('connection_locked');
  client=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_confirmation_recovery_worker.jvmaliylbifeboxavrox',password,
   ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-confirmation-recovery'});
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('tls_required');
  const {rows:[v]}=await client.query('select current_user as role, session_user as session_role, current_database() as db');
  if(v?.role!=='ks_confirmation_recovery_worker'||v.session_role!=='ks_confirmation_recovery_worker'||v.db!=='postgres')throw Error('worker_identity_required');
  const store=createRecoveryGatewayStore({client,identity,revalidate});
  if(operation==='send'){
   // Route-level explicit digest is mandatory; never act on a newly approved snapshot by accident.
   if(!/^[a-f0-9]{64}$/.test(reviewDigest||''))return {status:'requires_review'};
   const boundStore={...store,read:async ref=>{
    const v=await store.read(ref);
    if(v?.recoveryState)return v;
    if(!v?.record||v.review?.digest!==reviewDigest||recoveryReviewDigest(v.record)!==reviewDigest)return {record:null};
    return v;
   }};
   return await createConfirmationRecoveryIntegration({env,store:boundStore,payments,transport:createRecoveryResendTransport({env,fetchImpl}),now})(sessionId);
  }
  const {record,recoveryState}=await store.read(sessionId);
  if(!record||recoveryState)return {status:'requires_review'};
  const expectedDigest=recoveryReviewDigest(record);
  if(operation==='inspect')return {status:'review_required',reviewDigest:expectedDigest,amountCents:record.amountCents,tier:record.tier,connections:record.connections,expiresAt:record.expiresAt};
  if(reviewDigest!==expectedDigest||evidence!=='reviewed_no_acceptance_found')return {status:'requires_review'};
  return {status:await store.approve(sessionId,record,reviewDigest,evidence)?'approved':'requires_review'};
 }catch{return {status:'requires_review'};}finally{if(client)await client.end().catch(()=>{});}
}
