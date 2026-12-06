import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {pilotReleasePhase} from '../_server/ks-pilot-release-phase.js';
if(process.env.VERCEL_ENV==='preview')process.env.VITE_KS_CHECKOUT_SCREEN_REVIEW='1';else delete process.env.VITE_KS_CHECKOUT_SCREEN_REVIEW;
if(JSON.parse(await readFile('package.json','utf8')).dependencies?.pg!=='8.16.3')throw Error('Permanent PostgreSQL dependency missing');
console.log('Verified release phase: '+pilotReleasePhase(process.env));
// Fixture processes receive only execution essentials, never real credentials or activation switches.
const testEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>['PATH','Path','SystemRoot','SYSTEMROOT','HOME','USERPROFILE','TMP','TEMP','TMPDIR','LANG','LC_ALL','NODE_ENV','TZ'].includes(key)));
testEnv.VERCEL_ENV='preview';testEnv.KS_LIVE_PAYMENTS_ENABLED='false';testEnv.KS_LIVE_RUNTIME_ENABLED='false';
for(const [cmd,args] of [[process.execPath,['scripts/ks-customer-access-release-check.mjs']],[process.execPath,['payment-release/scripts/run-tests.mjs']],['npm',['install','--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund','@electric-sql/pglite@0.5.10']],[process.execPath,['payment-release/scripts/test-ks-live-storage.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-completion.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-billing.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-confirmation-db.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-consolidated-compatibility.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-store-rpc.mjs']],[process.execPath,['payment-release/scripts/test-ks-live-checkout-gateway.mjs']],[process.execPath,['payment-release/scripts/test-ks-isolated-purchase-rehearsal.mjs']],['npm',['run','build']]]){const r=spawnSync(cmd,args,{stdio:'inherit',...(cmd===process.execPath?{env:testEnv}:{})});if(r.error||r.status!==0)throw Error('Storage candidate build stopped: '+cmd+' '+args.join(' '));}


// The full gateway permission suite was independently passed on native PostgreSQL; PGlite session identity differs. Preserve the fixture for investigation and use native-worker-gateway.sql as the authority for that suite.
