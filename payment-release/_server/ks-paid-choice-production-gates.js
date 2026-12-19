// Server-only gates. No default production enablement, no fixture impersonation.
const names=['USA Channels','Movies English','Series English'];
export function paidChoiceProductionEnabled(env={}){
 return env.VERCEL_ENV==='production'&&env.KS_LIVE_RUNTIME_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false'&&env.KS_PAID_CHOICE_ENABLED==='true'
 &&!env.KS_PAID_CHOICE_REHEARSAL&&!env.KS_AUTO_EXECUTION_CANDIDATE&&!env.KS_AUTO_SCHEDULE_CANDIDATE;
}
function approvedPaidChoiceMapping(env={}){
 if(env.KS_PAID_CHOICE_PROVIDER_VERIFIED!=='true'||typeof env.KS_PAID_CHOICE_APPROVED_BOUQUETS!=='string'||env.KS_PAID_CHOICE_APPROVED_BOUQUETS.length>512)throw Error('paid_choice_bouquets_unverified');
 let value;try{value=JSON.parse(env.KS_PAID_CHOICE_APPROVED_BOUQUETS);}catch{throw Error('paid_choice_bouquets_unverified');}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==names.length||names.some(n=>!Object.hasOwn(value,n)||!Number.isInteger(value[n])||value[n]<1||value[n]>2147483647))throw Error('paid_choice_bouquets_unverified');
 const ids=names.map(n=>value[n]).sort((a,b)=>a-b);
 if(new Set(ids).size!==3)throw Error('paid_choice_bouquets_unverified');
 return Object.fromEntries(names.map(n=>[n,value[n]]));
}
export function approvedPaidChoiceBouquets(env={}){
 return Object.values(approvedPaidChoiceMapping(env)).sort((a,b)=>a-b);
}
export function paidChoiceAdmissionEnabled(env={}){
 if(!paidChoiceProductionEnabled(env)||env.KS_PAID_CHOICE_CHECKOUT_ENABLED!=='true')return false;
 try{approvedPaidChoiceBouquets(env);return true;}catch{return false;}
}
export function selectPaidChoiceBouquets(packageIds,env){
 const approved=approvedPaidChoiceBouquets(env);
 if(!Array.isArray(packageIds)||approved.some(x=>!packageIds.includes(x)))throw Error('paid_choice_bouquets_unavailable');
 return approved;
}
export function assertPaidChoiceBouquets(ids,env){
 if(JSON.stringify(ids)!==JSON.stringify(approvedPaidChoiceBouquets(env)))throw Error('paid_choice_bouquets_mismatch');
}
// Probe from the authenticated restricted automatic worker, before claiming
// any order or admitting a checkout. This is read-only, never acquires a
// claim, and refuses the previously tested locked-but-not-activated schema.
export async function paidChoiceDatabaseReady(client,env){
 const sql=`select current_user='ks_auto_order_worker' and session_user='ks_auto_order_worker' and current_database()='postgres'
 and exists(select 1 from pg_namespace n where n.nspname='ks_paid_choice_private' and obj_description(n.oid,'pg_namespace')=$1 and has_schema_privilege(current_user,n.oid,'USAGE') and not has_schema_privilege(current_user,n.oid,'CREATE') and has_schema_privilege('service_role',n.oid,'USAGE') and not has_schema_privilege('anon',n.oid,'USAGE,CREATE') and not has_schema_privilege('authenticated',n.oid,'USAGE,CREATE'))
 and (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_paid_choice_private'
  and p.proname in ('activation_version_for_claim','ks_read_paid_checkout_choice_for_fulfillment','reserve_activation','load_activation') and has_function_privilege(current_user,p.oid,'EXECUTE'))=4
 and (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_paid_choice_private' and has_function_privilege(current_user,p.oid,'EXECUTE'))=4
 and (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
  and p.proname in ('ks_reserve_public_new_checkout_with_choice','ks_bind_public_new_checkout_with_choice','ks_read_verified_paid_choice_login')
  and has_function_privilege('service_role',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE'))=3
 and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_paid_choice_private' and c.relkind='r' and has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 and exists(select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace where t.tgrelid='public.ks_live_provisioning_attempts'::regclass and t.tgname='ks_paid_choice_activation_version' and t.tgenabled in ('O','A') and n.nspname='ks_paid_choice_private' and p.proname='guard_activation_version')
 and position('new.login_envelope->>''version'' is distinct from ''2''' in pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure))>0 as v`;
 try{const {rows:[r]}=await client.query(sql,[JSON.stringify(approvedPaidChoiceMapping(env))]);return r?.v===true;}catch{return false;}
}

// Admission's independent pre-claim database authority check. No provider call
// and no new database grant. Checkout cannot start Stripe without this proof.
export async function verifyPaidChoiceAdmissionReady(env,connect){
 if(!paidChoiceAdmissionEnabled(env)||typeof connect!=='function')return false;
 const password=env.KS_AUTO_WORKER_DB_PASSWORD,ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8');
 if(!/^[a-f0-9]{96}$/.test(password||'')||password===env.KS_LIVE_WORKER_DB_PASSWORD||!ca.includes('-----BEGIN CERTIFICATE-----'))return false;
 let client;
 try{
  client=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_auto_order_worker.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:10000,query_timeout:5000,application_name:'ks-paid-choice-readiness'});
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)return false;
  return await paidChoiceDatabaseReady(client,env);
 }catch{return false;}
 finally{if(client)await client.end().catch(()=>{});}
}
