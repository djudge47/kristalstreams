import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
for(const file of ['test-ks-public-catalog-policy.mjs','test-ks-public-checkout-admission.mjs','test-ks-public-checkout-guidance.mjs','test-ks-live-receipt-candidate.mjs','test-ks-live-webhook-candidate.mjs','test-ks-payment-preview-adapter.mjs','test-ks-stripe-sdk.mjs','test-ks-production-webhook.mjs','test-ks-webhook-registration.mjs','test-ks-checkout-candidate.mjs','test-ks-verified-checkout-route.mjs','test-ks-live-checkout-screen.mjs','test-ks-live-payment-status.mjs','test-ks-live-provisioning-review.mjs','test-ks-live-worker-contract.mjs','test-ks-live-credential-candidate.mjs','test-ks-verified-live-credential.mjs','test-ks-live-dashboard.mjs','test-ks-live-confirmation-sender.mjs','test-ks-live-resend-transport.mjs','test-ks-live-execution-store.mjs','test-ks-live-provider-read.mjs','test-ks-live-production-worker.mjs','test-ks-live-operator-gateway.mjs','test-ks-production-runtime.mjs','test-ks-live-admin-fulfillment.mjs','test-ks-pilot-ui.mjs','test-ks-pilot-release-phase.mjs','test-ks-auto-order-route.mjs']){
 const r=spawnSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url))],{stdio:'inherit'});
 if(r.error||r.status!==0)throw Error('Payment release test failed: '+file);
}
console.log('PASS: all locked payment release test suites');
