import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {pilotReleasePhase} from '../_server/ks-pilot-release-phase.js';
if(process.env.VERCEL_ENV==='preview')process.env.VITE_KS_CHECKOUT_SCREEN_REVIEW='1';else delete process.env.VITE_KS_CHECKOUT_SCREEN_REVIEW;
if(JSON.parse(await readFile('package.json','utf8')).dependencies?.pg!=='8.16.3')throw Error('Permanent PostgreSQL dependency missing');
const phase=pilotReleasePhase(process.env);
// Derive browser access from validated release mode; never inherit a stale dashboard flag.
process.env.VITE_KS_LIVE_CATALOG_UI=phase==='automatic'?'1':'0';
console.log('Verified release phase: '+phase);
// Verify actual production credentials in the normal release build, not a separate deployment.
if(process.env.VERCEL_ENV==='production'&&['locked','receipt'].includes(phase)){
 const {default:pg}=await import('pg');
 const password=process.env.KS_AUTO_WORKER_DB_PASSWORD,ca=Buffer.from(process.env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8');
 if(!/^[a-f0-9]{96}$/.test(password)||!ca.includes('-----BEGIN CERTIFICATE-----'))throw Error('Automatic worker credential configuration invalid');
 const client=new pg.Client({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_auto_order_worker.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-release-worker-readiness'});
 try{
  await client.connect();
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error();
  await client.query('begin read only');
  const {rows:[v]}=await client.query("select current_user as role,session_user as session_role,current_database() as db,current_setting('transaction_read_only') as read_only,has_schema_privilege(current_user,'ks_auto_execution_gateway','USAGE,CREATE') as gateway,has_table_privilege(current_user,'public.ks_payment_receipts','SELECT,INSERT,UPDATE,DELETE') as receipts");
  if(v?.role!=='ks_auto_order_worker'||v.session_role!==v.role||v.db!=='postgres'||v.read_only!=='on'||v.gateway!==false||v.receipts!==false)throw Error();
  await client.query('rollback');
  console.log('PASS: Production build worker credential, verified TLS, identity and locked access; no writes');
 }catch{throw Error('Production build worker connection verification failed');}
 finally{await client.end().catch(()=>{});}
}
// Read-only package verification for the approved Bronze policy. Never invoke a write adapter.
if(process.env.VERCEL_ENV==='production'&&phase==='receipt'){
 try{
  const {createLiveProviderReadAdapter}=await import('../_server/ks-live-provider-read.js');
  const {buildPaidPlanMapping,validateMappedPackage}=await import('../../_server/ks-roomba-plan-mapping.js');
  const {creditUnits}=await import('../../_server/ks-paid-approval.js');
  const snap=await createLiveProviderReadAdapter({env:process.env}).snapshot();
  const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snap.checkedAt).toISOString(),packages:snap.packages});
  const catalog=mapping.entries.map(entry=>{
   const pkg=validateMappedPackage(entry,snap.packages.find(x=>x.id===entry.provider.id));
   return {tier:entry.tier,connections:entry.connections,months:pkg.duration.count,priceCents:entry.customerPriceCents,packageId:pkg.id,fingerprint:entry.provider.fingerprint,costUnits:creditUnits(pkg.credits).toString()};
  });
  if(catalog.length!==20||new Set(catalog.map(p=>p.packageId)).size!==20||catalog.some(p=>BigInt(p.costUnits)<=0n))throw Error('invalid_complete_catalog');
  console.log('PASS: Complete 20-package catalog balance units '+creditUnits(snap.account.credits).toString());
  for(const p of catalog)console.log('KS CATALOG '+JSON.stringify(p));
  const entry=mapping.entries.find(x=>x.tier==='bronze'&&x.connections===1);
  const pkg=validateMappedPackage(entry,snap.packages.find(x=>x.id===entry?.provider.id));
  if(creditUnits(pkg.credits)!==1000000n||creditUnits(snap.account.credits)<3000000n||pkg.duration.count!==1||pkg.maxConnections!==1)throw Error();
  console.log('PASS: Bronze policy read-only verification '+JSON.stringify({resellerId:snap.account.id,packageId:pkg.id,packageFingerprint:entry.provider.fingerprint,costUnits:'1000000',dailyUnits:'3000000',reserveUnits:'2000000',maxDailyOrders:3,balanceSufficient:true}));
 }catch{throw Error('Approved Bronze policy catalog or balance requires review');}
}
// Fixture processes receive only execution essentials, never real credentials or activation switches.
const testEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>['PATH','Path','SystemRoot','SYSTEMROOT','HOME','USERPROFILE','TMP','TEMP','TMPDIR','LANG','LC_ALL','NODE_ENV','TZ'].includes(key)));
testEnv.VERCEL_ENV='preview';testEnv.KS_LIVE_PAYMENTS_ENABLED='false';testEnv.KS_LIVE_RUNTIME_ENABLED='false';
for(const [cmd,args] of [[process.execPath,['scripts/ks-customer-access-release-check.mjs']],[process.execPath,['payment-release/scripts/run-tests.mjs']],['npm',['install','--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund','@electric-sql/pglite@0.5.10']],[process.execPath,['payment-release/scripts/test-ks-live-storage.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-completion.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-billing.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-confirmation-db.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-consolidated-compatibility.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-store-rpc.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-checkout-gateway.mjs']],[process.execPath,['payment-release/scripts/test-ks-isolated-purchase-rehearsal.mjs']],[process.execPath,['payment-release/scripts/run-ks-hosted-native-rehearsal.mjs']],['npm',['run','build']]]){const r=spawnSync(cmd,args,{stdio:'inherit',...(cmd===process.execPath?{env:testEnv}:{})});if(r.error||r.status!==0)throw Error('Storage candidate build stopped: '+cmd+' '+args.join(' '));}


// The full gateway permission suite was independently passed on native PostgreSQL; PGlite session identity differs. Preserve the fixture for investigation and use native-worker-gateway.sql as the authority for that suite.
