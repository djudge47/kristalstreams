import { createBoundCheckout } from '../../_server/ks-checkout-intent.js';
import { validateOrder, PaymentError } from '../../_server/ks-payment-validation.js';
const origin='https://kristalstream.com';
const allowedOrigins=new Set([origin,'https://www.kristalstream.com']);
export function checkoutAdmissionEnabled(env=process.env){
 return env.VERCEL_ENV==='production'&&env.KS_CHECKOUT_INTENT_ENABLED==='true'&&env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED==='true'&&env.KS_LIVE_RECEIPT_ONLY_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false';
}
// Unregistered, new-service-only checkout candidate. No legacy fulfillment.
export function createCheckoutCandidate({env={},auth,admin,stripe,now=Date.now}={}){
 return async function checkout({method,headers,body}={}){
  if(!checkoutAdmissionEnabled(env))throw new PaymentError(503,'Checkout is locked.');
  if(method!=='POST')throw new PaymentError(405,'Method not allowed.');
  if(!allowedOrigins.has(headers?.origin))throw new PaymentError(403,'Open checkout on Kristal Streams.');
  const token=typeof headers.authorization==='string'&&/^Bearer ([^\s]+)$/i.exec(headers.authorization);
  if(!token)throw new PaymentError(401,'Sign in before checkout.');
  if(!body||typeof body!=='object'||Array.isArray(body)||body.purchaseKind!=='new_service'||body.renewalCustomerId!==undefined)throw new PaymentError(400,'Only new-service checkout is supported.');
  const allowed=new Set(['plan','connections','interval','price','purchaseKind','checkoutRequestId','checkoutReference']);
  if(Object.keys(body).some(k=>!allowed.has(k)))throw new PaymentError(400,'Invalid checkout fields.');
  const order=validateOrder(body);
  const {data,error}=await auth.auth.getUser(token[1]);
  if(error||!data?.user)throw new PaymentError(401,'Sign in before checkout.');
  return createBoundCheckout({body,user:data.user,order,context:{environment:'production',live:true,receiptOnlyLive:true,admin,stripe},origin,env,now});
 };
}
