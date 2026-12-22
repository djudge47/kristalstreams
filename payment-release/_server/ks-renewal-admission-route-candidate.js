import { PaymentError } from '../../_server/ks-payment-validation.js';
import { createRenewalCheckoutCandidate } from './ks-renewal-checkout-candidate.js';
import { renewalReceiptEnabled } from './ks-renewal-receipt-handoff.js';
import { createOwnedRenewalServiceResolver } from './ks-renewal-owned-service.js';

// Private route composition, intentionally unregistered. A trusted, persistent
// worker policy and GET-only provider adapter are mandatory injected dependencies.
// No default policy, provider transport, service key or live release.
export function createRenewalAdmissionRouteCandidate({
  env={}, auth, admin, stripe, readProviderSnapshot, verifyReady, now=Date.now,
}={}) {
  return async ({method,headers,body}={}) => {
    if (!renewalReceiptEnabled(env) || env.KS_RENEWAL_CHECKOUT_ENABLED !== 'true'
      || env.KS_CHECKOUT_INTENT_ENABLED !== 'true' || env.KS_LIVE_CUSTOMER_ADMISSION_ENABLED !== 'true'
      || env.KS_LIVE_CHECKOUT_ROUTE_ENABLED !== 'true' || env.KS_LIVE_RUNTIME_ENABLED !== 'true'
      || typeof verifyReady !== 'function' || typeof readProviderSnapshot !== 'function') {
      throw new PaymentError(503,'Renewal checkout is locked.');
    }
    if (method !== 'POST') throw new PaymentError(405,'Method not allowed.');
    if (!['https://kristalstream.com','https://www.kristalstream.com'].includes(headers?.origin)
      || !/^application\/json(?:\s*;|$)/i.test(headers?.['content-type'] || '')) throw new PaymentError(403,'Use the Kristal Streams website.');
    const bearer = typeof headers?.authorization === 'string' && headers.authorization.length <= 8192
      && /^Bearer ([^\s]+)$/.exec(headers.authorization);
    if (!bearer) throw new PaymentError(401,'Sign in before renewal.');
    if (!body || typeof body !== 'object' || Array.isArray(body) || JSON.stringify(body).length > 4096) {
      throw new PaymentError(400,'Invalid renewal request.');
    }
    const {data,error} = await auth.auth.getUser(bearer[1]);
    if (error || !data?.user) throw new PaymentError(401,'Sign in before renewal.');
    return createRenewalCheckoutCandidate({body,user:data.user,origin:headers.origin,env,now,
      context:{environment:'production',live:true,receiptOnlyLive:true,admin,stripe},
      resolveOwnedService:createOwnedRenewalServiceResolver({admin,user:data.user,now}),
      readProviderSnapshot,verifyReady});
  };
}
