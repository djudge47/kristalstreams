import { renewalReceiptEnabled } from './ks-renewal-receipt-handoff.js';
import { createBoundCheckout } from '../../_server/ks-checkout-intent.js';
import { PaymentError, validateOrder } from '../../_server/ks-payment-validation.js';
import { buildRequestedRenewalReview } from '../../_server/ks-crm-renewal-order-review.js';
import { getCustomerRetailPrice, retailPlans } from '../../_shared/ks-retail-pricing.js';

const unavailable = () => new PaymentError(503, 'Automatic renewal is not available. Do not start a replacement payment.');
const reviewRequired = () => new PaymentError(409, 'This service needs renewal review before payment.');
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const requestId = v => uuid(v) && v[14] === '4' && '89ab'.includes(v[19]);
const allowed = new Set(['purchaseKind', 'checkoutRequestId', 'renewalCustomerId', 'checkoutReference', 'plan', 'connections', 'interval', 'price']);

// Private admission candidate, not an HTTP handler. The caller must supply a
// verified Auth user, configured origin, owner-scoped resolver and read-only
// provider reader. No browser values may supply these dependencies. A future
// persistent readiness policy must attest the actual end-to-end completion
// worker, including provider semantics, before a payable session can exist.
// This module deliberately has no default readiness policy or route.
export async function createRenewalCheckoutCandidate({
  body, user, context, origin, env = process.env, now = Date.now,
  resolveOwnedService, readProviderSnapshot, verifyReady,
} = {}) {
  if (!renewalReceiptEnabled(env) || env.KS_RENEWAL_CHECKOUT_ENABLED !== 'true' || env.KS_CHECKOUT_INTENT_ENABLED !== 'true'
    || env.VERCEL_ENV !== 'production' || context?.environment !== 'production'
    || context.live !== true || context.receiptOnlyLive !== true
    || typeof verifyReady !== 'function' || typeof resolveOwnedService !== 'function'
    || typeof readProviderSnapshot !== 'function') throw unavailable();
  if (!['https://www.kristalstream.com', 'https://kristalstream.com'].includes(origin)) throw new PaymentError(403, 'Use the Kristal Streams website.');
  if (!uuid(user?.id) || user.is_anonymous !== false || !user.email
    || !Number.isFinite(Date.parse(user.email_confirmed_at))) throw new PaymentError(403, 'Confirm your email and sign in.');
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !allowed.has(key))
    || body.purchaseKind !== 'renewal' || !requestId(body.checkoutRequestId)
    || !uuid(body.renewalCustomerId)
    || (body.checkoutReference !== undefined && (typeof body.checkoutReference !== 'string'
      || !/^cs_live_[A-Za-z0-9]+$/.test(body.checkoutReference)))) {
    throw new PaymentError(400, 'Choose your linked service and retry renewal.');
  }

  const order = validateOrder(body);
  const requested = { months: retailPlans[order.tier].months, connections: order.connections };
  const selection = { userId: user.id, customerId: body.renewalCustomerId };
  if (await verifyReady(selection) !== true) throw unavailable();
  const owned = await resolveOwnedService(selection);
  // The trusted resolver must revalidate the approved link, current Auth
  // identity and external line binding, not merely query CRM by UUID.
  if (owned?.userId !== user.id || owned.customer?.id !== selection.customerId
    || owned.approved !== true || owned.customer.trial !== false) throw reviewRequired();
  const customer = { ...owned.customer };
  const price = getCustomerRetailPrice(customer);
  if (!price || price.months !== requested.months || price.connections !== requested.connections
    || price.totalCents !== order.cents) throw reviewRequired();

  const snapshot = await readProviderSnapshot({ customerId: customer.id, externalId: customer.external_id });
  let review;
  try {
    review = buildRequestedRenewalReview({ ...snapshot, customer }, requested, now());
  } catch { throw reviewRequired(); }
  if (review.status !== 'catalog_compatible' || review.currentMonths !== requested.months
    || review.currentConnections !== requested.connections
    || review.packageId !== String(snapshot.line.packageId)) throw reviewRequired();
  // Reconfirm the exact saved price, service identity and link after provider
  // reads. The reserve RPC independently checks the current external binding.
  const current = await resolveOwnedService(selection);
  const fields = ['id','external_id','username','trial','source','payment_status','package_name','connections_allowed','monthly_price','expiration_at'];
  if (current?.userId !== user.id || current.approved !== true
    || fields.some(field => current.customer?.[field] !== customer[field])) throw reviewRequired();
  // Reconfirm readiness after provider reads. No provider mutation here.
  if (await verifyReady(selection) !== true || now() >= Date.parse(review.validUntil)) throw unavailable();
  return createBoundCheckout({ body, user, order, context, origin: 'https://kristalstream.com', env, now,
    expectedExternalId: Number(customer.external_id) });
}
