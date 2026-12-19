import { createHash, randomBytes } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createRoombaPreviewHandler } from '../../_server/ks-roomba-preview.js';
import { createFixieDispatcher } from '../../_server/ks-fixie-proxy.js';
import { buildPaidPlanMapping, validateMappedPackage } from '../../_server/ks-roomba-plan-mapping.js';
import { creditUnits } from '../../_server/ks-paid-approval.js';

// One-off Vercel PREVIEW build only: no provider writes, SQL, Stripe,
// customer/line lookup, keys in output, or production promotion.
if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== 'diagnostic/ks-bouquet-preflight-20261218') {
  throw Error('CATALOG PREFLIGHT REFUSED: not the reviewed preview branch');
}
const env = Object.freeze({ VERCEL_ENV: 'preview', ROOMBA_API_URL: process.env.ROOMBA_API_URL,
 ROOMBA_API_KEY: process.env.ROOMBA_API_KEY, FIXIE_URL: process.env.FIXIE_URL,
 ROOMBA_PREVIEW_SECRET: randomBytes(32).toString('hex'), ROOMBA_TRIAL_CREATE_ENABLED:'false' });
const agents = new Set();
const dispatcherFactory = value => {const agent=createFixieDispatcher(value); agents.add(agent); return agent;};
const allowedFailure = new Set(['not_configured','endpoint_not_approved','invalid_configuration','invalid_proxy_configuration','connection_failed','unexpected_response','unauthorized']);
async function read(readAction, expected) {
  let status,body;
  await createRoombaPreviewHandler({ env, readAction, dispatcherFactory })(
    {method:'GET',headers:{authorization:'Bearer '+env.ROOMBA_PREVIEW_SECRET}},
    {setHeader(){},status(n){status=n;return this;},json(v){body=v;return this;}}
  );
  if(status!==200||body?.status!==expected||body?.transport!=='fixie'||body?.mode!=='read-only'||body?.databaseWrites!==false) {
    const diagnosis=allowedFailure.has(body?.status)?body.status:'unverified';
    console.log('CATALOG PREFLIGHT READ FAILED: '+readAction+' '+diagnosis);
    throw Error('upstream_unavailable');
  }
  return body;
}
try {
  const started=Date.now();
  const account=(await read('user_info','connected')).account;
  const packages=(await read('packages','packages_ready')).packages;
  if(Date.now()-started>35000||!/^[1-9]\d{0,14}$/.test(String(account?.id)))throw Error('stale_or_unknown_reseller');
  const pinned=JSON.parse(await readFile(new URL('../config/ks-paid-choice-approved-bouquets.json',import.meta.url),'utf8'));
  const ids=[pinned['USA Channels'],pinned['Movies English'],pinned['Series English']].sort((a,b)=>a-b);
  if(JSON.stringify(ids)!=='[1,60,63]'||Object.keys(pinned).length!==3)throw Error('mapping_pin');
  const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(started).toISOString(),packages});
  const mapped=mapping.entries.map(entry=>{
    const pkg=validateMappedPackage(entry,packages.find(p=>p.id===entry.provider.id));
    return {item:[entry.tier,entry.connections,pkg.id,entry.provider.fingerprint,String(creditUnits(pkg.credits)),entry.customerPriceCents],all:ids.every(id=>pkg.bouquetIds.includes(id))};
  }).sort((a,b)=>a.item[0]<b.item[0]?-1:a.item[0]>b.item[0]?1:a.item[1]-b.item[1]);
  const proof=createHash('sha256').update(JSON.stringify([String(account.id),mapped.map(x=>x.item)])).digest('hex');
  if(mapped.length!==20||proof!=='ff99e7fe921e779daac5b83d1dc4eff27cfce2b51da716711dc48077dff35e04')throw Error('reviewed_reseller_or_catalog_mismatch');
  if(mapped.some(x=>!x.all))throw Error('approved_bouquet_missing');
  const balance=creditUnits(account.credits),affordable=mapped.filter(x=>balance>=BigInt(x.item[4])+2000000n).length;
  if(!affordable)throw Error('reserve_not_preserved');
  console.log('PASS: PREVIEW authenticated provider read matches the production reseller and exact reviewed 20/20 package fingerprint.');
  console.log('PASS: USA Channels (1), Movies English (60), Series English (63) are present in all 20 approved packages.');
  console.log('PASS: '+affordable+'/20 packages affordable after the reviewed 2-credit reserve. No credits spent; no writes.');
  await mkdir('dist',{recursive:true});
  await writeFile('dist/index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Kristal Streams read-only preflight</title><h1>Read-only preview catalog preflight passed</h1><p>20/20 approved mappings verified. No customer, provider or payment record changed.</p><p>Not a live release.</p></html>');
} catch {
  console.error('CATALOG PREFLIGHT STOPPED: read-only catalog or reviewed fingerprint not verified. No writes attempted.');
  process.exitCode=1;
} finally {
  await Promise.allSettled([...agents].map(agent=>agent.close()));
}
