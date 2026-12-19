import assert from 'node:assert/strict';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {checkedNewOrder,requestVerifiedCheckout} from '../../src/lib/liveCheckoutClient.js';
import {readFile} from 'node:fs/promises';
let n=0;
for(const [tier,p] of Object.entries(retailPlans))for(let connections=1;connections<=5;connections++){
  const order={plan:tier,connections,interval:p.interval,price:p.prices[connections-1]/100};
  assert.deepEqual(checkedNewOrder(order),order);n++;
  await assert.rejects(()=>requestVerifiedCheckout({enabled:false,order,confirmed:true,fetchImpl:()=>{throw Error('NETWORK NOT ALLOWED')}}),/locked/);n++;
}
const read=relative=>readFile(new URL(relative,import.meta.url),'utf8');
const ui=await read('../../src/pages/LiveCheckoutReview.tsx');
assert(ui.includes('pilot?pilotCheckoutUiEnabled:(checkoutUiEnabled||paidChoiceCheckoutUiEnabled)'));
assert(ui.includes('const paidChoice=!pilot&&paidChoiceCheckoutUiEnabled'));
assert(ui.includes('paidChoice?requestPaidChoiceCheckout:requestVerifiedCheckout'));
assert(ui.includes('!enabled||!order||!confirmed'));
assert(ui.includes('This page cannot take payment.'));
assert(ui.includes('Contact support about this plan'));
assert(!ui.includes('Checkout preview'));
const flags=await read('../../src/lib/liveCheckoutFlags.ts');
assert(flags.includes("checkoutUiEnabled=publicCatalogUiEnabled&&import.meta.env.VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED!=='1'"));
assert(flags.includes('paidChoiceCheckoutUiEnabled=paidChoiceUiActive(import.meta.env)'));
assert(flags.includes('paymentStatusUiEnabled=livePilotUiEnabled||publicCatalogUiEnabled'));
assert((await read('../../src/App.tsx')).includes('checkoutReviewEnabled||checkoutUiEnabled?<P.LiveCheckoutReview />:<PaymentUnavailable />'));
console.log('PASS '+(n+11)+' checkout lock and guidance checks; all 20 plan prices, no checkout network requests.');
