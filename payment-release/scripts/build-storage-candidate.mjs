import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {pilotReleasePhase} from '../_server/ks-pilot-release-phase.js';
import {paidChoiceDatabaseReady} from '../_server/ks-paid-choice-production-gates.js';
import {observeProviderPreflightFetch} from './ks-provider-preflight-diagnostics.mjs';
import {paidChoiceBuildMode,checkPaidChoiceBuildCatalog,applyPaidChoiceBuildFlags} from './ks-paid-choice-build-gate.mjs';
if(process.env.VERCEL_ENV==='preview')process.env.VITE_KS_CHECKOUT_SCREEN_REVIEW='1';else delete process.env.VITE_KS_CHECKOUT_SCREEN_REVIEW;
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='dev/ks-self-service-trial-candidate-20261216')process.env.VITE_KS_TRIAL_PREVIEW='1';else delete process.env.VITE_KS_TRIAL_PREVIEW;
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='dev/ks-public-trial-credentials-20261217')process.env.VITE_KS_STREAMING_CREDENTIALS_PREVIEW='1';else delete process.env.VITE_KS_STREAMING_CREDENTIALS_PREVIEW;
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='preview/ks-existing-auto-link-20261217')process.env.VITE_KS_EXISTING_LINK_PREVIEW='1';else delete process.env.VITE_KS_EXISTING_LINK_PREVIEW;
// Do not advertise existing-customer linking when its independent read-only server
// gate cannot run. Check only the configured identity and presence of credentials;
// never print credentials, contact a provider, claim a line, or write a database.
if(process.env.VERCEL_ENV==='production'&&process.env.KS_EXISTING_CUSTOMER_LINK_ENABLED==='true'){
 try {
  const {existingLinkEnabled,createExistingLinkProvider,existingLinkReadEnvironment}=await import('../../_server/ks-existing-link-provider.js');
  const readEnv=existingLinkReadEnvironment(process.env);
  if(!existingLinkEnabled(readEnv)||process.env.VITE_SUPABASE_URL!=='https://jvmaliylbifeboxavrox.supabase.co'||
     !process.env.VITE_SUPABASE_ANON_KEY||!process.env.SUPABASE_SERVICE_ROLE_KEY||
     typeof createExistingLinkProvider({env:readEnv}).verify!=='function') throw Error();
  process.env.VITE_KS_EXISTING_LINK_UI='1';
  console.log('PASS: existing-customer production read-only server gate and provider configuration; no provider or database request.');
 }catch{throw Error('Existing-customer read-only activation preflight failed; do not change shared provider gates.');}
}else delete process.env.VITE_KS_EXISTING_LINK_UI;
if(process.env.VERCEL_ENV==='production'&&process.env.KS_PUBLIC_TRIAL_RUNTIME_ENABLED==='true')process.env.VITE_KS_PUBLIC_TRIAL_UI='1';else delete process.env.VITE_KS_PUBLIC_TRIAL_UI;
// Only a boolean is exposed; the operator, order, credentials and window stay server-side.
const {recoveryRouteEnabled}=await import('../_server/ks-confirmation-recovery-route.js');
if(process.env.VERCEL_ENV==='production'&&process.env.KS_CONFIRMATION_RECOVERY_ROUTE_ENABLED==='true'){
 if(!recoveryRouteEnabled(process.env))throw Error('Recovery release gate inconsistent');
 const {default:pg}=await import('pg');
 const password=process.env.KS_CONFIRMATION_RECOVERY_DB_PASSWORD,ca=Buffer.from(process.env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8');
 if(!/^[a-f0-9]{96}$/.test(password||'')||password===process.env.KS_LIVE_WORKER_DB_PASSWORD||password===process.env.KS_AUTO_WORKER_DB_PASSWORD||!ca.includes('-----BEGIN CERTIFICATE-----'))throw Error('Recovery worker connection configuration invalid');
 const client=new pg.Client({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_confirmation_recovery_worker.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-confirmation-recovery-release'});
 try{
  await client.connect();
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error();
  await client.query('begin read only');
  const {rows:[v]}=await client.query("select current_user as role,session_user as session_role,current_database() as db,current_setting('transaction_read_only') as read_only,has_schema_privilege(current_user,'ks_confirmation_recovery','USAGE') as gateway,has_schema_privilege(current_user,'ks_confirmation_recovery','CREATE') as create_schema,(select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_confirmation_recovery' and has_function_privilege(current_user,p.oid,'EXECUTE')) as functions,(select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('ks_confirmation_recovery','public','auth') and c.relkind in ('r','p','v','m','f') and has_schema_privilege(current_user,n.oid,'USAGE') and has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as tables");
  if(v?.role!=='ks_confirmation_recovery_worker'||v.session_role!==v.role||v.db!=='postgres'||v.read_only!=='on'||v.gateway!==true||v.create_schema!==false||v.functions!==5||v.tables!==0)throw Error();
  await client.query('rollback');
  process.env.VITE_KS_CONFIRMATION_RECOVERY_UI='1';
  console.log('PASS: Recovery worker verified TLS, dedicated identity and five restricted gateway grants; no writes or email.');
 }catch{throw Error('Recovery worker verification failed; no release');}
 finally{await client.end().catch(()=>{});}
}else delete process.env.VITE_KS_CONFIRMATION_RECOVERY_UI;
// The UI enables only for a short-lived, explicit production recovery window.
const {originalLoginRecoveryEnabled}=await import('../../_server/ks-admin-original-login-recovery.js');
if(originalLoginRecoveryEnabled(process.env))process.env.VITE_KS_CRM_ORIGINAL_LOGIN_RECOVERY='1';else delete process.env.VITE_KS_CRM_ORIGINAL_LOGIN_RECOVERY;
if(JSON.parse(await readFile('package.json','utf8')).dependencies?.pg!=='8.16.3')throw Error('Permanent PostgreSQL dependency missing');
if(process.env.VERCEL_ENV==='production'&&process.env.KS_CRM_MANUAL_ADJUSTMENT_ENABLED==='true')process.env.VITE_KS_CRM_MANUAL_ADJUSTMENT='1';else delete process.env.VITE_KS_CRM_MANUAL_ADJUSTMENT;
if(process.env.VERCEL_ENV==='production'&&process.env.KS_CRM_HISTORICAL_PAYMENT_ENABLED==='true')process.env.VITE_KS_CRM_HISTORICAL_PAYMENT='1';else delete process.env.VITE_KS_CRM_HISTORICAL_PAYMENT;
const phase=pilotReleasePhase(process.env);
const approvedPaidChoicePolicy=JSON.parse(await readFile(new URL('../config/ks-paid-choice-approved-bouquets.json',import.meta.url),'utf8'));
const choiceMode=paidChoiceBuildMode(process.env,phase,approvedPaidChoicePolicy);
let choiceDatabaseVerified=false,choiceCatalogVerified=false;
console.log('Verified release phase: '+phase);
// Verify actual production credentials in the normal release build, not a separate deployment.
if(process.env.VERCEL_ENV==='production'&&['locked','receipt','automatic'].includes(phase)){
 const {default:pg}=await import('pg');
 const password=process.env.KS_AUTO_WORKER_DB_PASSWORD,ca=Buffer.from(process.env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8');
 if(!/^[a-f0-9]{96}$/.test(password)||!ca.includes('-----BEGIN CERTIFICATE-----'))throw Error('Automatic worker credential configuration invalid');
 const client=new pg.Client({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:'ks_auto_order_worker.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-release-worker-readiness'});
 try{
  await client.connect();
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error();
  await client.query('begin read only');
  const {rows:[v]}=await client.query("select current_user as role,session_user as session_role,current_database() as db,current_setting('transaction_read_only') as read_only,has_schema_privilege(current_user,'ks_auto_execution_gateway','USAGE') as gateway,has_schema_privilege(current_user,'ks_auto_execution_gateway','CREATE') as create_schema,has_table_privilege(current_user,'public.ks_payment_receipts','SELECT,INSERT,UPDATE,DELETE') as receipts,(select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_auto_execution_gateway' and has_function_privilege(current_user,p.oid,'EXECUTE')) as gateway_functions,(select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_auto_execution_gateway' and c.relkind in ('r','p','v','m') and has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) as private_tables");
  if(v?.role!=='ks_auto_order_worker'||v.session_role!==v.role||v.db!=='postgres'||v.read_only!=='on'||v.gateway!==(phase==='automatic')||v.create_schema!==false||v.gateway_functions!==(phase==='automatic'?5:0)||v.private_tables!==0||v.receipts!==false)throw Error();
  if(choiceMode!=='legacy'){
   choiceDatabaseVerified=await paidChoiceDatabaseReady(client,process.env);
   if(!choiceDatabaseVerified)throw Error('Paid-choice database activation not verified');
  }
  await client.query('rollback');
  console.log('PASS: Production build worker credential, verified TLS, identity and exact restricted gateway privileges; no writes');
 }catch{throw Error('Production build worker connection verification failed');}
 finally{await client.end().catch(()=>{});}
}
// Public catalog cutover: production credentials, no provider writes or test payments.
// Only fixed stage labels are emitted; original admission rules remain unchanged.
let catalogStage='module_load';
if(process.env.VERCEL_ENV==='production'&&['receipt','automatic'].includes(phase))try{
 const {createHash}=await import('node:crypto');
 const {createLiveProviderReadAdapter}=await import('../_server/ks-live-provider-read.js');
 const {buildPaidPlanMapping,validateMappedPackage}=await import('../../_server/ks-roomba-plan-mapping.js');
 const {creditUnits}=await import('../../_server/ks-paid-approval.js');
 const {fetch}=await import('undici');
 catalogStage='provider_configuration';
 const adapter=createLiveProviderReadAdapter({env:{...process.env,KS_LIVE_PROVIDER_WRITE_ENABLED:'false'},fetchImpl:observeProviderPreflightFetch(fetch)});
 catalogStage='provider_snapshot';
 const snap=await adapter.snapshot();
 catalogStage='catalog_mapping';
 const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snap.checkedAt).toISOString(),packages:snap.packages});
 const validatedPackages=[];
 const values=mapping.entries.map(entry=>{
   const pkg=validateMappedPackage(entry,snap.packages.find(p=>p.id===entry.provider.id));
   validatedPackages.push(pkg);
   return [entry.tier,entry.connections,pkg.id,entry.provider.fingerprint,String(creditUnits(pkg.credits)),entry.customerPriceCents];
 }).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]-b[1]);
 catalogStage='credit_balance_validation';
 const balance=creditUnits(snap.account.credits);
 catalogStage='reviewed_catalog_identity';
 const proof=createHash('sha256').update(JSON.stringify([String(snap.account.id),values])).digest('hex');
 if(values.length!==20||proof!=='ff99e7fe921e779daac5b83d1dc4eff27cfce2b51da716711dc48077dff35e04')throw Error('Catalog or reseller mismatch');
 catalogStage='credit_reserve';
 const availablePlans=values.filter(p=>balance>=BigInt(p[4])+2000000n).length;
 if(!availablePlans)throw Error('No affordable plan preserves reserve');
 catalogStage='paid_choice_catalog';
 if(choiceMode!=='legacy')choiceCatalogVerified=checkPaidChoiceBuildCatalog(process.env,validatedPackages);
 console.log('PASS: Fresh production provider identity and 20/20 exact reviewed catalog mappings; ' + availablePlans + '/20 currently affordable after two-credit reserve; no provider writes.');
}catch{throw Error('Public catalog read-only cutover preflight failed at '+catalogStage+'; no provider write dispatched');}
applyPaidChoiceBuildFlags(process.env,choiceMode,{databaseVerified:choiceDatabaseVerified,catalogVerified:choiceCatalogVerified,phase,approved:approvedPaidChoicePolicy});
if(choiceMode!=='legacy')console.log('PASS: Paid-choice exact reviewed programming, restricted database activation and live package read; '+(choiceMode==='admission'?'new checkout interface approved for this build':'completion only, new checkout interface locked')+'; no provider writes.');
// Fixture processes receive only execution essentials, never real credentials or activation switches.
const testEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>['PATH','Path','SystemRoot','SYSTEMROOT','HOME','USERPROFILE','TMP','TEMP','TMPDIR','LANG','LC_ALL','NODE_ENV','TZ'].includes(key)));
testEnv.VERCEL_ENV='preview';testEnv.KS_LIVE_PAYMENTS_ENABLED='false';testEnv.KS_LIVE_RUNTIME_ENABLED='false';
for(const [cmd,args] of [[process.execPath,['scripts/ks-customer-access-release-check.mjs']],[process.execPath,['scripts/test-ks-customer-tickets.mjs']],[process.execPath,['--test','scripts/test-ks-trial-preview.mjs']],[process.execPath,['--test','scripts/test-ks-self-service-trial-candidate.mjs','scripts/test-ks-trial-pilot-runtime.mjs','scripts/test-ks-trial-confirmation-transport.mjs','scripts/test-ks-trial-public-runtime.mjs','scripts/test-ks-trial-return.mjs']],[process.execPath,['payment-release/scripts/run-tests.mjs']],[process.execPath,['payment-release/scripts/test-ks-confirmation-recovery-route.mjs']],['npm',['install','--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund','@electric-sql/pglite@0.5.10']],[process.execPath,['scripts/test-ks-trial-public-admission.mjs']],[process.execPath,['scripts/test-ks-existing-customer-navigation.mjs']],[process.execPath,['--test','scripts/test-ks-existing-link-state.mjs']],[process.execPath,['scripts/test-ks-existing-link.mjs']],[process.execPath,['scripts/test-ks-existing-link-db.mjs']],[process.execPath,['--test','scripts/test-ks-bouquet-selection.mjs','scripts/test-ks-bouquet-read-review.mjs','scripts/test-ks-bouquet-update-rehearsal.mjs']],[process.execPath,['scripts/test-ks-new-paid-setup.mjs']],[process.execPath,['scripts/test-ks-roomba-customer-status.mjs']],[process.execPath,['scripts/test-ks-crm-paid-status-permissions.mjs']],[process.execPath,['scripts/test-ks-paid-line-status.mjs']],[process.execPath,['--test','scripts/test-ks-crm-status-retry.mjs']],[process.execPath,['scripts/test-ks-admin-original-login-recovery.mjs']],[process.execPath,['scripts/test-ks-crm-service-sync.mjs']],[process.execPath,['--test','scripts/test-ks-programming-draft.mjs','scripts/test-ks-programming-config.mjs','scripts/test-ks-programming-catalog.mjs','scripts/test-ks-programming-assignment-review.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-storage.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-completion.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-billing.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-confirmation-db.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-consolidated-compatibility.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-store-rpc.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-checkout-gateway.mjs']],[process.execPath,['payment-release/scripts/test-ks-public-catalog-admission.mjs']],[process.execPath,['--test','payment-release/scripts/test-ks-paid-choice-build-gate.mjs','payment-release/scripts/test-ks-paid-choice-browser-checkout.mjs']],[process.execPath,['payment-release/scripts/test-ks-paid-choice-verified-bouquets.mjs']],[process.execPath,['payment-release/scripts/test-ks-isolated-purchase-rehearsal.mjs']],['npm',['run','build']]]){const r=spawnSync(cmd,args,{stdio:'inherit',...(cmd===process.execPath?{env:testEnv}:{})});if(r.error||r.status!==0)throw Error('Storage candidate build stopped: '+cmd+' '+args.join(' '));}


// The full gateway permission suite was independently passed on native PostgreSQL; PGlite session identity differs. Preserve the fixture for investigation and use native-worker-gateway.sql as the authority for that suite.





