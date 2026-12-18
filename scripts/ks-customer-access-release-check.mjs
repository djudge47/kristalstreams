import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
const read=p=>readFile(p,'utf8');
const app=await read('src/App.tsx'),sup=await read('src/lib/supabase.ts'),stripe=await read('src/lib/stripe.ts'),config=JSON.parse(await read('vercel.json'));
for(const p of ['recovery-checkout'])assert(app.includes('<Route path="'+p+'" element={<PaymentUnavailable />} />'));
assert(app.includes('checkoutReviewEnabled||paymentStatusUiEnabled?<P.LivePaymentReturn />:<PaymentUnavailable />'));assert(app.includes('checkoutReviewEnabled||pilotCheckoutUiEnabled?<P.LiveCheckoutReview pilot />:<PaymentUnavailable />'));assert((await read('src/lib/liveCheckoutFlags.ts')).includes('paymentStatusUiEnabled=livePilotUiEnabled||publicCatalogUiEnabled'));
assert(app.includes('checkoutReviewEnabled||checkoutUiEnabled?<P.LiveCheckoutReview />:<PaymentUnavailable />'));assert((await read('src/lib/liveCheckoutFlags.ts')).includes('checkoutUiEnabled=publicCatalogUiEnabled'));
assert(!sup.includes("url.pathname === '/functions/v1/recovery-package-checkout'"));assert(!sup.includes("url.pathname === '/functions/v1/recovery-sandbox-checkout'"));
assert(stripe.includes('checkoutIntentEnabled=false')&&stripe.includes('checkoutIntentLive=false'));assert(!stripe.includes('.invoke(')&&!stripe.includes('location.assign'));
assert(config.git.deploymentEnabled===false);assert(config.routes[0].status===403&&config.routes[0].src==='^/api(?:$|/(?!ks-stripe-webhook$|ks-create-checkout$|ks-payment-status$|ks-live-streaming-login$|ks-live-operator$|ks-auto-order$|ks-roomba-crm$|ks-trial-preview$|ks-trial-preview-readiness$|ks-trial-pilot$|ks-trial-public$|ks-existing-customer-link$).*)$');assert(!config.buildCommand.includes('VITE_KS_NEW_SERVICE_SANDBOX=1'));
const api=await readdir('api').catch(e=>{if(e.code==='ENOENT')return [];throw e;});assert.deepEqual(api.sort(),['ks-auto-order.js','ks-create-checkout.js','ks-existing-customer-link.js','ks-live-operator.js','ks-live-streaming-login.js','ks-payment-status.js','ks-roomba-crm.js','ks-stripe-webhook.js','ks-trial-pilot.js','ks-trial-preview-readiness.js','ks-trial-preview.js','ks-trial-public.js'],'Only explicitly allowlisted secured payment and worker endpoints may be registered');
const route=new RegExp(config.routes[0].src); for(const path of ['/api','/api/','/api/provision','/api/ks-create-checkout/','/api/ks-create-checkout.js','/api/ks-stripe-webhook/','/api/ks-stripe-webhook.js'])assert(route.test(path),path); assert(!route.test('/api/ks-stripe-webhook'));assert(!route.test('/api/ks-create-checkout'));assert(!route.test('/api/ks-payment-status'));assert(!route.test('/api/ks-live-streaming-login'));assert(!route.test('/api/ks-live-operator'));assert(!route.test('/api/ks-auto-order'));assert(route.test('/api/ks-auto-order/'));assert(route.test('/api/ks-auto-order.js'));assert(route.test('/api/ks-auto-order/extra'));assert(route.test('/api/ks-live-operator/'));assert(route.test('/api/ks-live-streaming-login/'));assert((await read('_shared/ks-live-credential-view.js')).includes('liveCredentialDashboardEnabled=livePilotUiEnabled||publicCatalogUiEnabled'));assert(route.test('/api/ks-payment-status/'));
assert(!route.test('/api/ks-roomba-crm'));assert(route.test('/api/ks-roomba-crm/'));assert(route.test('/api/ks-roomba-crm.js'));
for(const path of ['/api/ks-trial-preview','/api/ks-trial-preview-readiness','/api/ks-trial-pilot','/api/ks-trial-public','/api/ks-existing-customer-link']){assert(!route.test(path));assert(route.test(path+'/'));assert(route.test(path+'.js'));}
const crmRoute=await read('_server/ks-restored-crm-read-route.js');
assert(crmRoute.includes("req.method!=='GET'")&&crmRoute.includes("['customer-status','customer-comparison']"));
await import('./test-ks-restored-crm-read-route.mjs');
console.log('PASS: customer-access release checkout locked; exact secured payment and worker API allowlist; no generic provisioning API; automatic deployments disabled');


