// Server-only receipt-gated handoff. Never expose the choice to a browser.
// No provider operation or payment mutation.
import {paidChoiceProductionEnabled} from './ks-paid-choice-production-gates.js';
import {validatePaidSession} from '../../_server/ks-payment-validation.js';
import {verifiedCheckoutIntent} from '../../_server/ks-checkout-intent.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
import {paidChoiceOrderDigest} from './ks-paid-choice-checkout-rehearsal.js';
import {openPaidCredentialChoice} from './ks-paid-credential-reservation.js';

const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
const unavailable=()=>new Error('paid_credential_handoff_requires_review');

async function readCore({env={},admin,stripe,ownerId,reference}={},production=false){
 if(!(production?paidChoiceProductionEnabled(env):env.KS_PAID_CHOICE_REHEARSAL==='fixture-only'&&env.KS_PAID_CHOICE_ENABLED!=='true')||!uuid(ownerId)||typeof reference!=='string'||reference.length>200||!/^cs_live_[A-Za-z0-9]+$/.test(reference))throw unavailable();
 try{
  // Retrieve the exact settled paid session independently; do not trust a
  // caller's claim of payment, or only an event/metadata supplied by a browser.
  const s=await stripe.checkout.sessions.retrieve(reference,{expand:['payment_intent.latest_charge']});
  const p=validatePaidSession(s,true,ownerId);
  verifySettledPaidIntent(s,p,true);
  if(p.sessionId!==reference||s.client_reference_id!==ownerId||s.metadata.purchase_kind!=='new_service'||s.metadata.checkout_binding_version!=='1'||!uuid(s.metadata.checkout_request_id))throw unavailable();
  const intent=await verifiedCheckoutIntent(s,{environment:'production',live:true,admin},ownerId);
  if(intent.kind!=='new_service'||intent.newServiceAttested!==true||intent.receiptOnly!==true||intent.userId!==ownerId||intent.sessionId!==reference)throw unavailable();
  const context={kind:'new_service',ownerId,requestId:s.metadata.checkout_request_id,orderDigest:paidChoiceOrderDigest(p.tier,p.connections)};
  const {data,error}=await admin.rpc('ks_read_paid_checkout_choice_for_fulfillment',{p_owner:ownerId,p_request_id:context.requestId,p_session_id:reference,p_payment_intent_id:p.intentId,p_order_digest:context.orderDigest});
  const receipt=data?.receipt,reservation=data?.reservation;
  if(error||!receipt||receipt.user_id!==ownerId||receipt.checkout_session_id!==reference||receipt.payment_intent_id!==p.intentId||receipt.livemode!==true||receipt.tier!==p.tier||receipt.connections!==p.connections||receipt.duration_days!==p.days||receipt.amount_cents!==p.cents||receipt.currency!=='usd'||!reservation||!uuid(reservation.choice_id)||reservation.owner_id!==ownerId||reservation.request_id!==context.requestId||reservation.checkout_session_id!==reference||reservation.order_digest!==context.orderDigest)throw unavailable();
  // No random credential is generated here. A generated choice must be
  // materialized once by the future atomic provisioning reservation.
  return {choiceId:reservation.choice_id,ownerId,requestId:context.requestId,reference,paymentIntentId:p.intentId,orderDigest:context.orderDigest,choice:openPaidCredentialChoice(reservation.envelope,context,env)};
 }catch{throw unavailable();}
}

export const readPaidChoiceForFulfillmentRehearsal=deps=>readCore(deps,false);
export const readProductionPaidChoiceForFulfillment=deps=>readCore(deps,true);
