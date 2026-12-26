// Build-time admission only. Runtime and database gates remain independent.
// Locked is the default. Two deliberately disjoint production pilot phases.
const receiptFlags=['KS_LIVE_RUNTIME_ENABLED','KS_LIVE_RECEIPT_WEBHOOK_ENABLED','KS_LIVE_RECEIPT_ONLY_ENABLED','KS_LIVE_PAYMENT_STATUS_ENABLED'];
const checkoutFlags=['KS_CHECKOUT_INTENT_ENABLED','KS_LIVE_CHECKOUT_ROUTE_ENABLED','KS_LIVE_CUSTOMER_ADMISSION_ENABLED'];
const fulfillmentFlags=['KS_LIVE_CREDENTIAL_ENABLED','KS_LIVE_WORKER_ENABLED','KS_LIVE_EXECUTION_STORE_ENABLED','KS_LIVE_PROVIDER_WRITE_ENABLED','KS_LIVE_OPERATOR_ROUTE_ENABLED'];
const all=[...receiptFlags,...checkoutFlags,...fulfillmentFlags,'KS_LIVE_EMAIL_ENABLED'];
export function pilotReleasePhase(env={}){
 const mode=env.KS_LIVE_PILOT_RELEASE_MODE||'locked';
 const active=k=>env[k]==='true';
 if(active('KS_AUTO_SCHEDULE_ENABLED')&&(mode!=='automatic'||env.VERCEL_ENV!=='production'))throw Error('Automatic schedule requires production automatic phase');
 const publicRequested=env.VITE_KS_PUBLIC_CATALOG_UI==='1'||active('KS_PUBLIC_CATALOG_POLICY_ENABLED')||active('KS_PUBLIC_CHECKOUT_ENABLED');
 if(publicRequested&&(mode!=='automatic'||env.VERCEL_ENV!=='production'||env.VITE_KS_PUBLIC_CATALOG_UI!=='1'||env.VITE_KS_LIVE_PILOT_UI==='1'||env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1'||!active('KS_PUBLIC_CATALOG_POLICY_ENABLED')||!active('KS_PUBLIC_CHECKOUT_ENABLED')||env.KS_PUBLIC_CATALOG_DAILY_UNITS!=='47000000'))throw Error('Public catalog release flags inconsistent');
 if(mode==='locked'){
  // Preview has a pre-existing sandbox checkout-intent flag. It cannot enable production routes.
  const forbidden=env.VERCEL_ENV==='preview'?all.filter(k=>k!=='KS_CHECKOUT_INTENT_ENABLED'):all;
  if(forbidden.some(active)||env.KS_LIVE_PAYMENTS_ENABLED==='true'||env.VITE_KS_LIVE_PILOT_UI==='1')throw Error('Locked build has active commercial flags');
  return mode;
 }
 if(env.VERCEL_ENV!=='production'||env.KS_LIVE_PAYMENTS_ENABLED!=='false'||(!publicRequested&&env.VITE_KS_LIVE_PILOT_UI!=='1')||env.KS_LIVE_PROVIDER_READ_ENABLED!=='true')throw Error('Pilot release environment invalid');
 const enabled=mode==='receipt'?new Set([...receiptFlags,...checkoutFlags]):mode==='fulfillment'?new Set([...receiptFlags,...fulfillmentFlags,'KS_LIVE_EMAIL_ENABLED']):mode==='automatic'?new Set([...receiptFlags,...checkoutFlags,...fulfillmentFlags.filter(k=>k!=='KS_LIVE_OPERATOR_ROUTE_ENABLED'),'KS_LIVE_EMAIL_ENABLED']):null;
 if(mode==='automatic'&&(!/^[a-f0-9]{96}$/.test(env.KS_AUTO_WORKER_DB_PASSWORD||'')||env.KS_AUTO_WORKER_DB_PASSWORD===env.KS_LIVE_WORKER_DB_PASSWORD||typeof env.CRON_SECRET!=='string'||env.CRON_SECRET.length<16||env.KS_AUTO_EXECUTION_CANDIDATE||env.KS_AUTO_SCHEDULE_CANDIDATE))throw Error('Automatic pilot configuration incomplete');
 if(!enabled||all.some(k=>enabled.has(k)?env[k]!=='true':env[k]!=='false'))throw Error('Pilot phase flags inconsistent');
 return mode;
}
