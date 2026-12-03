// Server-only, exact-function transaction runner. Staged; no API route imports it.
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
const host='aws-0-us-east-2.pooler.supabase.com',role='ks_saved_order_worker';
const names=['reserve_saved_candidate','load_saved_candidate','handoff_saved_candidate','record_saved_candidate','reconcile_saved_candidate','complete_saved_candidate'];
const queries=new Set(["select ks_saved_execution_gateway.reserve_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::text,$6::uuid,$7::text,$8::bigint,$9::timestamptz,$10::timestamptz,$11::integer[],$12::jsonb,$13::text) as result","select ks_saved_execution_gateway.load_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text) as result","select ks_saved_execution_gateway.handoff_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::uuid,$8::text,$9::bigint,$10::timestamptz,$11::timestamptz) as result","select ks_saved_execution_gateway.record_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::text,$8::text,$9::text,$10::text,$11::integer,$12::integer[],$13::timestamptz) as result","select ks_saved_execution_gateway.reconcile_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text) as result","select ks_saved_execution_gateway.complete_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::text) as result"]);
export const armed=env=>env?.VERCEL_ENV==='preview'&&env?.KS_SAVED_EXECUTION_ARMED==='one-saved-order-one-credit';
export function createSavedExecutionDb({env=process.env,ClientClass=Client}={}){
 if(!armed(env))throw Error('saved_execution_not_armed');
 return {kind:'restricted-postgres',async transaction(sql,params){
  if(!armed(env)||!queries.has(sql)||!Array.isArray(params))throw Error('saved_execution_query_denied');
  if(!/^[a-f0-9]{64}$/.test(env.KS_SAVED_WORKER_DB_PASSWORD||''))throw Error('worker_config');
  const client=new ClientClass({host,port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password:env.KS_SAVED_WORKER_DB_PASSWORD,ssl:{rejectUnauthorized:true,servername:host,ca:readTrustedCa(env.KS_SAVED_WORKER_DB_CA_B64)},connectionTimeoutMillis:8000,query_timeout:8000,application_name:'ks-one-saved-order'});
  client.on('error',()=>{});
  try{
   await client.connect();
   if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('worker_tls_required');
   await client.query('begin');
   await client.query("set local statement_timeout='7s'");
   await client.query("set local lock_timeout='3s'");
   const {rows:[r]}=await client.query("select session_user::text as session_role,current_user::text as active_role,current_setting('transaction_read_only')='off' as writable,has_function_privilege(current_user,'ks_saved_execution_gateway.prepare_saved(uuid,uuid,bigint,uuid,text,uuid,integer[],jsonb,text)','EXECUTE') as legacy_prepare");
   if(r?.session_role!==role||r.active_role!==role||r.writable!==true||r.legacy_prepare!==false)throw Error('worker_boundary');
   const {rows:[g]}=await client.query("select count(*)::integer as installed,count(*) filter(where has_function_privilege(current_user,p.oid,'EXECUTE'))::integer as callable from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_saved_execution_gateway' and p.proname=any($1::text[])",[names]);
   if(g?.installed!==6||g.callable!==6)throw Error('execution_gateway_not_armed');
   const result=await client.query(sql,params);
   if(result.rows?.length!==1)throw Error('execution_result_required');
   // Never return a positive handoff before the durable COMMIT acknowledgement.
   await client.query('commit');
   return result;
  }catch{try{await client.query('rollback')}catch{}throw Error('saved_execution_storage_unavailable');}
  finally{try{await client.end()}catch{}}
 }};
}

export async function completeVerifiedOrder({env=process.env,claims,ClientClass=Client}={}){
 if(env.VERCEL_ENV!=='preview'||env.KS_SAVED_EXECUTION_ARMED!=='locked-after-provider-verified')throw Error('completion_locked');
 const b=JSON.parse(env.KS_SAVED_COMPLETION_BINDING||'null');
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 if(!b||!uuid(b.claim_id)||!uuid(b.attempt_id)||!/^[a-f0-9]{64}$/.test(b.consent_hash)||!/^[A-Za-z0-9_.-]{8,64}$/.test(b.username)||!uuid(claims?.sub)||!uuid(claims?.session_id)||!Number.isSafeInteger(claims.exp)||claims.exp*1000<=Date.now())throw Error('completion_binding_required');
 if(!/^[a-f0-9]{64}$/.test(env.KS_SAVED_WORKER_DB_PASSWORD||''))throw Error('worker_config');
 const client=new ClientClass({host,port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password:env.KS_SAVED_WORKER_DB_PASSWORD,ssl:{rejectUnauthorized:true,servername:host,ca:readTrustedCa(env.KS_SAVED_WORKER_DB_CA_B64)},connectionTimeoutMillis:8000,query_timeout:15000,application_name:'ks-completion-only'});
 client.on('error',()=>{});
 try{
  await client.connect();
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('worker_tls_required');
  await client.query('begin');
  await client.query("set local statement_timeout='12s'");
  await client.query("set local lock_timeout='3s'");
  const {rows:[r]}=await client.query("select session_user::text as session_role,current_user::text as active_role,current_setting('transaction_read_only')='off' as writable");
  if(r?.session_role!==role||r.active_role!==role||r.writable!==true)throw Error('worker_boundary');
  const {rows:[g]}=await client.query("select count(*)::integer as installed,count(*) filter(where has_function_privilege(current_user,p.oid,'EXECUTE'))::integer as callable,count(*) filter(where p.proname='complete_saved_candidate' and has_function_privilege(current_user,p.oid,'EXECUTE'))::integer as completion_callable from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_saved_execution_gateway' and p.proname=any($1::text[])",[[...names,'prepare_saved','assert_saved_attempt_candidate','assert_admin_session']]);
  if(g?.installed!==9||g.callable!==1||g.completion_callable!==1)throw Error('completion_only_gateway_required');
  const {rows:[v]}=await client.query('select ks_saved_execution_gateway.complete_saved_candidate($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::text,$7::text) as result',[claims.sub,claims.session_id,claims.exp,b.claim_id,b.attempt_id,b.consent_hash,b.username]);
  const result=v?.result;
  if(result?.ok!==true||result.state!=='credentials_ready'||result.claim_id!==b.claim_id||result.attempt_id!==b.attempt_id||result.may_dispatch!==false)throw Error('completion_result_required');
  await client.query('commit');
  return {state:'credentials_ready',replayed:result.replayed===true,providerRequestAttempted:false,mayDispatch:false};
 }catch(e){try{await client.query('rollback')}catch{}throw Error('completion_transaction_unavailable');}
 finally{try{await client.end()}catch{}}
}
