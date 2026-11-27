// Recovery sandbox only. This module is deliberately not mounted as an API route.
// Dependencies are the original verified checkout and receipt helpers; no provisioning or email calls.
import {validatePaidSession} from './ks-payment-validation.js';
import {verifiedCheckoutIntent} from './ks-checkout-intent.js';
import {recordPaymentReceipt} from './ks-receipt-only.js';

export async function processRecoveryWebhook({rawBody,signature,context,secret,enabled,validatePaidSession,verifiedCheckoutIntent,recordPaymentReceipt}) {
  const result=(status,body)=>({status,body});
  if(enabled!==true||context?.environment!=="preview"||context?.live!==false||!/^whsec_[A-Za-z0-9]+$/.test(secret||""))return result(503,{error:"Sandbox receipt processing is disabled."});
  if(!rawBody||!Number.isSafeInteger(rawBody.byteLength)||rawBody.byteLength>1048576||typeof signature!=="string"||!signature||signature.length>4096)return result(400,{error:"Invalid webhook request."});
  let event;
  try{event=context.stripe.webhooks.constructEvent(rawBody,signature,secret);}catch{return result(400,{error:"Invalid webhook signature."});}
  if(event?.livemode!==false)return result(400,{error:"Wrong payment environment."});
  if(!["checkout.session.completed","checkout.session.async_payment_succeeded"].includes(event.type))return result(200,{received:true,recorded:false});
  const hint=event.data?.object;
  if(hint?.payment_status!=="paid")return result(200,{received:true,recorded:false});
  if(!/^cs_test_[A-Za-z0-9]{1,192}$/.test(hint.id||""))return result(400,{error:"Invalid sandbox checkout."});
  try{
    const session=await context.stripe.checkout.sessions.retrieve(hint.id);
    if(session?.id!==hint.id||session.livemode!==false||session.metadata?.checkout_binding_version!=="1")return result(409,{error:"Checkout requires review."});
    const payment=validatePaidSession(session,false);
    const binding=await verifiedCheckoutIntent(session,context,payment.userId);
    if(binding?.source!=="authenticated_checkout"||binding.userId!==payment.userId||binding.sessionId!==session.id)return result(409,{error:"Checkout requires review."});
    const receipt=await recordPaymentReceipt(session,false,payment.userId,context.admin);
    if(receipt?.payment_recorded!==true||receipt.order_queued!==true||receipt.activated!==false||receipt.provider_activated!==false)return result(503,{error:"Receipt storage needs review."});
    return result(200,{received:true,recorded:true});
  }catch{return result(503,{error:"Receipt verification needs review. Do not pay again."});}
}

export const handleRecoverySandboxReceipt = input => processRecoveryWebhook({...input,validatePaidSession,verifiedCheckoutIntent,recordPaymentReceipt});
