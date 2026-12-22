import { verifiedCheckoutIntent } from '../../_server/ks-checkout-intent.js';
import { routePaidOrder } from '../../_server/ks-paid-order-routing.js';
import { preparePaidRenewalReview, inspectPaidRenewalReview } from '../../_server/ks-paid-renewal-verification.js';
import { recordVerifiedLiveReceipt } from './ks-live-receipt-candidate.js';

export function renewalReceiptEnabled(env = {}) {
  return env.VERCEL_ENV === 'production' && env.KS_RENEWAL_RECEIPT_HANDOFF_ENABLED === 'true'
    && env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED === 'true' && env.KS_LIVE_RECEIPT_ONLY_ENABLED === 'true'
    && env.KS_LIVE_PAYMENTS_ENABLED === 'false';
}

// Called only after webhook signature verification and official Stripe
// retrieval with expanded settled charge. Never consults or writes XUI.
// Persist payment first; failures after receipt recording retry the same
// immutable reference via the existing idempotent database RPCs.
export function createRenewalReceiptHandoff({ env = {} } = {}) {
  return async ({ session, binding, admin } = {}) => {
    if (!renewalReceiptEnabled(env)) throw Error('renewal_receipt_locked');
    if (binding?.kind !== 'renewal' || binding.sessionId !== session?.id
      || session.metadata?.checkout_binding_version !== '2'
      || session.metadata.renewal_customer_id !== binding.customerId
      || session.metadata.purchase_kind !== 'renewal') throw Error('renewal_binding_required');
    const intent = await verifiedCheckoutIntent(session, { admin, environment: 'production', live: true }, binding.userId);
    if (intent.kind !== 'renewal' || intent.newServiceAttested !== false || intent.receiptOnly !== true) {
      throw Error('renewal_binding_required');
    }
    const receipt = await recordVerifiedLiveReceipt({ session, binding, admin });
    // A completed replay must not reopen an order or acquire a new approval.
    if (receipt.orderStatus === 'setup_complete') return { code: 'renewal_receipt_recorded' };
    const route = await routePaidOrder(session, true, binding.userId, admin);
    if (route.destination !== 'renewal_review') return { code: 'renewal_review_required' };
    const review = await preparePaidRenewalReview(session, binding.userId, admin);
    return { code: review.state === 'awaiting_verification' ? 'renewal_receipt_recorded' : 'renewal_review_required' };
  };
}

// Independent review worker for a trusted persisted operation. It uses the
// current database binding before/after a provider snapshot. Even a compatible
// quote is not an approval, dispatch claim or authority to spend credits.
export async function reviewPreparedSamePackageRenewal({ admin, provider, reference, ownerId, operationId, now }) {
  const evidence = await inspectPaidRenewalReview({ admin, provider, reference, ownerId, operationId, now });
  if (evidence.result.state !== 'verified_for_review' || !evidence.quote) {
    return { state: 'review_required', mayDispatch: false };
  }
  const quote = JSON.parse(evidence.quote.canonical);
  if (quote.currentPackageId !== quote.packageId
    || evidence.result.quote.currentMonths !== quote.months
    || evidence.result.quote.currentConnections !== quote.connections) {
    return { state: 'review_required', mayDispatch: false };
  }
  return { state: 'awaiting_execution_policy', mayDispatch: false, operationId,
    validUntil: evidence.quote.validUntil };
}
