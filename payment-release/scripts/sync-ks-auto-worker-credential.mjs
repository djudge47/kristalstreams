// Operator-local credential transfer; no checkout, dispatch, grants or deployment.
import pg from 'pg';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const role='ks_auto_order_worker';
const password=process.env.KS_LOCAL_WORKER_PASSWORD;
const ca=readFileSync(process.env.KS_LOCAL_WORKER_CA,'utf8');
if(!/^[a-f0-9]{96}$/.test(password||'')||!ca.includes('-----BEGIN CERTIFICATE-----')){console.error('STOPPED: local encrypted credential or certificate invalid');process.exit(2);}
const client=new pg.Client({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-local-credential-transfer'});
try{
 await client.connect();
 if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error();
 const {rows:[r]}=await client.query("select current_user as role, session_user as session_role, current_database() as db, has_schema_privilege(current_user,'ks_auto_execution_gateway','USAGE,CREATE') as gateway, has_table_privilege(current_user,'public.ks_payment_receipts','SELECT,INSERT,UPDATE,DELETE') as receipts");
 if(r?.role!==role||r.session_role!==role||r.db!=='postgres'||r.gateway!==false||r.receipts!==false)throw Error();
}catch{console.error('STOPPED: existing local worker credential could not be verified; Vercel was not changed');process.exitCode=3;}
finally{await client.end().catch(()=>{});}
if(process.exitCode)process.exit(process.exitCode);
console.log('PASS: Existing dedicated worker credential verified over TLS.');
const dir=mkdtempSync(join(tmpdir(),'ks-vercel-worker-link-'));
try{
 mkdirSync(join(dir,'.vercel'));
 writeFileSync(join(dir,'.vercel','project.json'),JSON.stringify({projectId:'prj_cN2EaV7Bsg2IfTXSVCBdZuPhqdDA',orgId:'team_75RZhBzhVHfeQdAD6KsMxBMF',projectName:'kristalstreams'}));
 const env={...process.env};delete env.KS_LOCAL_WORKER_PASSWORD;delete env.KS_LOCAL_WORKER_CA;
 const r=spawnSync('npx.cmd --yes vercel@64.2.0 env add KS_AUTO_WORKER_DB_PASSWORD production --force --sensitive --scope djudge47-7683s-projects',{shell:true,cwd:dir,input:password+'\n',encoding:'utf8',env,windowsHide:true,timeout:120000});
 if(r.error||r.status!==0){console.error('STOPPED: Vercel credential update failed; no secrets printed.');process.exitCode=4;}
 else console.log('PASS: Existing production worker variable updated using verified database credential.');
}finally{rmSync(dir,{recursive:true,force:true});}
