import pg from 'pg';
import {createHmac} from 'node:crypto';
const env=process.env;
let client,stage='configuration';
try{
 if(env.VERCEL_ENV!=='production'||env.KS_LIVE_WORKER_ENABLED!=='false'||env.KS_LIVE_EXECUTION_STORE_ENABLED!=='false'||env.KS_LIVE_PROVIDER_WRITE_ENABLED!=='false'||env.KS_LIVE_PAYMENTS_ENABLED!=='false')throw Error();
 const ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8');
 const password=env.KS_LIVE_WORKER_DB_PASSWORD;
 const approval=env.KS_LIVE_APPROVAL_KEY;
 if(!ca.includes('-----BEGIN CERTIFICATE-----')||!password||!/^[A-Za-z0-9+/]{43}=$/.test(approval||'')||approval===env.KS_LIVE_LOGIN_ENCRYPTION_KEY||approval===password||! /^[0-9a-f-]{36}$/i.test(env.KS_LIVE_OPERATOR_ID||''))throw Error();
 const key=Buffer.from(approval,'base64');
 if(key.length!==32||createHmac('sha256',key).update('ks-live-approval-audit').digest().length!==32)throw Error();
 stage='tls_connection';
 client=new pg.Client({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_live_order_worker.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-locked-worker-audit'});
 await client.connect();
 if(client.connection.stream.encrypted!==true||client.connection.stream.authorized!==true)throw Error();
 stage='identity';
 const {rows:[identity]}=await client.query("select current_user as role,session_user as session_role,current_database() as db,has_function_privilege(current_user,'ks_live_execution_gateway.invoke(uuid,uuid,bigint,text,jsonb)','EXECUTE') as operational_grant,has_table_privilege(current_user,'public.iptv_customers','SELECT') as crm_read,has_table_privilege(current_user,'public.ks_live_provisioning_attempts','SELECT') as attempt_read");
 if(identity.role!=='ks_live_order_worker'||identity.session_role!=='ks_live_order_worker'||identity.db!=='postgres'||identity.operational_grant!==false||identity.crm_read!==false||identity.attempt_read!==false)throw Error();
 stage='gateway';
 const {rows:[row]}=await client.query('select ks_live_execution_gateway.preflight() as result');
 const r=row.result;
 if(r?.mode!=='locked-preflight'||r.executionEnabled!==false||r.operatorConfigured!==true||r.providerWrites!==0||r.databaseWrites!==0)throw Error();
 console.log(JSON.stringify({status:'PASS',workerAuthenticated:true,tlsVerified:true,sessionIdentityVerified:true,administratorConfigured:true,approvalKeyVerified:true,executionEnabled:false,operationalGrant:false,directCustomerRead:false,providerWrites:0,databaseWrites:0}));
}catch{console.error('STOPPED: live worker connection audit failed at '+stage);process.exitCode=1;}
finally{if(client)await client.end().catch(()=>{});}
