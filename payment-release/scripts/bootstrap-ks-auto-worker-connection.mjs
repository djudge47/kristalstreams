// Explicit operator-run production connection bootstrap. No provisioning grants.
import pg from 'pg';
import {readFileSync} from 'node:fs';
import {randomBytes,pbkdf2Sync,createHmac,createHash} from 'node:crypto';
const host='aws-0-us-east-2.pooler.supabase.com',ref='jvmaliylbifeboxavrox',role='ks_auto_order_worker';
const adminPassword=process.env.KS_BOOTSTRAP_ADMIN_PASSWORD,workerPassword=process.env.KS_BOOTSTRAP_WORKER_PASSWORD;
const cert=readFileSync(process.env.KS_BOOTSTRAP_CA_FILE,'utf8');
if(!adminPassword||!/^([a-f0-9]{96})$/.test(workerPassword||'')||!cert.includes('-----BEGIN CERTIFICATE-----'))throw Error('Missing secure bootstrap input');
const connect=async(user,password)=>{
 const client=new pg.Client({host,port:5432,database:'postgres',user:user+'.'+ref,password,ssl:{ca:cert,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:15000,application_name:'ks-auto-connection-bootstrap'});
 try{await client.connect();if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('TLS verification failed');return client;}catch(e){await client.end().catch(()=>{});throw Error('Secure connection failed');}
};
const admin=await connect('postgres',adminPassword);
let worker,changed=false;
try{
 const {rows:[a]}=await admin.query(`select current_user='postgres' as admin,
  (select not enabled and enabled_until is null from ks_auto_execution_gateway.control where singleton) as locked,
  (select not enabled from public.ks_live_checkout_control where singleton) as checkout_locked,
  (select not enabled from ks_live_execution_gateway.execution_control where singleton) as manual_locked,
  (select not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolinherit and not rolreplication from pg_roles where rolname='ks_auto_order_worker') as role_locked,
  not has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','USAGE,CREATE') as schema_denied,
  not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_auto_execution_gateway' and has_function_privilege('ks_auto_order_worker',p.oid,'EXECUTE')) as functions_denied,
  not exists(select 1 from pg_auth_members m join pg_roles r on r.oid=m.member or r.oid=m.roleid where r.rolname='ks_auto_order_worker') as no_membership,
  not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not in ('pg_catalog','information_schema') and p.prosecdef and has_schema_privilege('ks_auto_order_worker',n.oid,'USAGE') and has_function_privilege('ks_auto_order_worker',p.oid,'EXECUTE')) as privileged_functions_denied,
  not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname not like 'pg_%' and n.nspname<>'information_schema' and c.relkind in ('r','v','m','p') and has_schema_privilege('ks_auto_order_worker',n.oid,'USAGE') and has_table_privilege('ks_auto_order_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as tables_denied,
  (select count(*)=0 from ks_auto_execution_gateway.dispatch_policy) as policy_empty,
  to_char(clock_timestamp() at time zone 'UTC'+interval '7 days','YYYY-MM-DD HH24:MI:SS')||'+00' as expires`.replace("clock_timestamp() at time zone 'UTC'+interval '7 days'","(clock_timestamp() at time zone 'UTC')+interval '7 days'"));
 if(!a||Object.entries(a).some(([k,v])=>k!=='expires'&&v!==true)||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\+00$/.test(a.expires))throw Error('Production bootstrap preconditions not met');
 // Derive a PostgreSQL SCRAM verifier locally; never send a plaintext password
 // in an ALTER ROLE SQL statement. The password stays in local memory.
 const salt=randomBytes(16),salted=pbkdf2Sync(workerPassword,salt,4096,32,'sha256');
 const stored=createHash('sha256').update(createHmac('sha256',salted).update('Client Key').digest()).digest('base64');
 const server=createHmac('sha256',salted).update('Server Key').digest('base64');
 const verifier='SCRAM-SHA-256$4096:'+salt.toString('base64')+'$'+stored+':'+server;
 changed=true;
 await admin.query("alter role ks_auto_order_worker login connection limit 2 valid until '"+a.expires+"' password '"+verifier+"'");
 worker=await connect(role,workerPassword);
 const {rows:[v]}=await worker.query("select current_user as role,session_user as session_role,current_database() as db,has_schema_privilege(current_user,'ks_auto_execution_gateway','USAGE,CREATE') as gateway");
 if(v?.role!==role||v.session_role!==role||v.db!=='postgres'||v.gateway!==false)throw Error('Dedicated worker identity verification failed');
 // Read-only queries only; permission checks do not attempt any dispatch.
 const {rows:[p]}=await worker.query("select has_table_privilege(current_user,'public.ks_live_provisioning_attempts','SELECT,INSERT,UPDATE,DELETE') as attempts,has_table_privilege(current_user,'public.ks_payment_receipts','SELECT,INSERT,UPDATE,DELETE') as receipts");
 if(p?.attempts!==false||p.receipts!==false)throw Error('Worker unexpectedly has direct table access');
 console.log('PASS: Verified dedicated worker TLS, role identity and denied direct database access.');
 console.log('PASS: Connection limit 2; credential expires '+a.expires+' UTC; automatic policy and all gateway permissions remain locked.');
}catch(e){
 if(changed){if(worker){await worker.end().catch(()=>{});worker=null;}try{await admin.query('alter role ks_auto_order_worker nologin password null');console.error('Automatic worker relocked after failed verification.');}catch{console.error('URGENT: Automatic worker login relock requires administrator review. Gateway grants remain absent.');}}
 console.error('STOPPED: '+(String(e.message).includes('preconditions')?'Production preconditions not met':'Connection bootstrap or verification failed. See relock status above.'));
 process.exitCode=1;
}finally{if(worker)await worker.end().catch(()=>{});await admin.end().catch(()=>{});}
