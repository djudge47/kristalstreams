import pg from 'pg';
import {X509Certificate} from 'node:crypto';
function readTrustedCa(value){
 if(typeof value!=='string'||value.length<100||value.length>65536||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('worker_ca_required');
 const bytes=Buffer.from(value,'base64');
 if(bytes.toString('base64')!==value)throw Error('worker_ca_invalid');
 const raw=bytes.toString('utf8').trim();
 const blocks=raw.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
 if(blocks&&raw.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,'').trim())throw Error('worker_ca_invalid');
 let certs;
 try{certs=(blocks||[bytes]).map(b=>new X509Certificate(b));}catch{throw Error('worker_ca_invalid');}
 if(!certs.length||certs.length>8||certs.some(c=>!c.ca||Date.parse(c.validFrom)>Date.now()||Date.parse(c.validTo)<=Date.now()))throw Error('worker_ca_invalid');
 return certs.map(c=>c.toString());
}

const {Client}=pg;
const host='aws-0-us-east-2.pooler.supabase.com',user='ks_saved_order_worker.jvmaliylbifeboxavrox',role='ks_saved_order_worker';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validClaims=c=>uuid(c?.sub)&&uuid(c?.session_id)&&Number.isSafeInteger(c?.exp)&&c.exp>Math.floor(Date.now()/1000)&&c.exp<=Math.floor(Date.now()/1000)+7200&&c.role==='authenticated'&&c.iss==='https://jvmaliylbifeboxavrox.supabase.co/auth/v1';
export function readVerifiedTokenClaims(token){const parts=token.split('.');if(parts.length!==3)throw Error('invalid_claims');const c=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));if(!validClaims(c))throw Error('invalid_claims');return c;}
export function createPrivateTransport({env=process.env,ClientClass=Client}={}){
 const connect=async(fn)=>{
  if(env.VERCEL_ENV!=='preview'||!/^([a-f0-9]{64})$/.test(env.KS_SAVED_WORKER_DB_PASSWORD||''))throw Error('worker_config');
  const client=new ClientClass({host,port:5432,database:'postgres',user,password:env.KS_SAVED_WORKER_DB_PASSWORD,ssl:{rejectUnauthorized:true,servername:host,ca:readTrustedCa(env.KS_SAVED_WORKER_DB_CA_B64)},connectionTimeoutMillis:8000,query_timeout:8000,application_name:'ks-preview-readiness'});
  client.on('error',()=>{});
  try {
   await client.connect();
   const socket=client.connection?.stream;
   if(socket?.encrypted!==true||socket?.authorized!==true)throw Error('worker_tls_required');
   await client.query('begin read only');
   const {rows:[r]}=await client.query("select session_user::text as session_role,current_user::text as active_role,has_function_privilege(current_user,'ks_saved_execution_gateway.preflight(uuid,uuid,bigint)','EXECUTE') as can_preflight,has_function_privilege(current_user,'ks_saved_execution_gateway.prepare_saved(uuid,uuid,bigint,uuid,text,uuid,integer[],jsonb,text)','EXECUTE') as can_prepare,current_setting('transaction_read_only')='on' as read_only");
   if(r?.session_role!==role||r.active_role!==role||r.can_preflight!==true||r.can_prepare!==false||r.read_only!==true)throw Error('worker_boundary');
   const {rows:[g]}=await client.query("select count(*)::integer as installed, count(*) filter(where has_function_privilege(current_user,p.oid,'EXECUTE'))::integer as callable from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_saved_execution_gateway' and p.proname in ('assert_saved_attempt_candidate','reserve_saved_candidate','load_saved_candidate','handoff_saved_candidate','record_saved_candidate','reconcile_saved_candidate','complete_saved_candidate')");
   if(g?.installed!==7||g.callable!==0)throw Error('candidate_boundary');
   return await fn(client);
  }finally{try{await client.query('rollback');}catch{}try{await client.end();}catch{}}
 };
 return {
  probe:()=>connect(async client=>{
   try{await client.query('select ks_saved_execution_gateway.preflight($1::uuid,$2::uuid,$3::bigint)', ['00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-000000000000',0]);}catch(e){if(e.code==='42501')return {connected:true,tlsVerified:true,roleVerified:true,readOnly:true,prepareDenied:true,invalidSessionDenied:true,installedCandidateFunctions:7,callableCandidateFunctions:0};throw e;}
   throw Error('invalid_session_accepted');
  }),
  preflight:(claims)=>{if(!validClaims(claims))throw Error('invalid_claims');return connect(async client=>{
   const {rows:[r]}=await client.query('select ks_saved_execution_gateway.preflight($1::uuid,$2::uuid,$3::bigint) as result',[claims.sub,claims.session_id,claims.exp]);
   const d=r?.result;
   if(d?.mode!=='read-only'||d.directWorkerVerified!==true||d.administratorSessionVerified!==true||d.sandboxOrderReady!==true||d.inactiveGuards!==3||d.executionEnabled!==false||d.prepareAllowed!==false||d.mayDispatch!==false||d.providerWrites!==0||d.databaseWrites!==0)throw Error('worker_preflight_blocked');
   return {directWorkerVerified:true,workerTlsVerified:true,workerReadOnly:true,privateGatewayVerified:true,inactiveGuards:3,installedCandidateFunctions:7,callableCandidateFunctions:0};
  });}
 };
}
