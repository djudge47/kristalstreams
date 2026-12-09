import { buildTwentyFourMonthReview } from '../../_server/ks-roomba-plan-mapping.js';

// Receipts and queue rows are loaded by the worker from trusted storage.
// This review validates the queued package against a current read-only catalog.
export function reviewCalendarFulfillment({ receipt, queued, packageSummary }) {
  if (!receipt || !queued || !/^cs_live_[A-Za-z0-9]{1,192}$/.test(receipt.checkout_session_id || '')
    || receipt.checkout_session_id !== queued.checkout_session_id
    || !/^pi_[A-Za-z0-9]{1,192}$/.test(receipt.payment_intent_id || '')
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(receipt.user_id || '')
    || receipt.duration_months !== 24 || receipt.currency !== 'usd'
    || !Number.isInteger(receipt.connections) || receipt.connections < 1 || receipt.connections > 5) {
    throw new Error('calendar_order_binding_invalid');
  }
  const entry = buildTwentyFourMonthReview(packageSummary).entries[receipt.connections - 1];
  if (entry.customerPriceCents !== receipt.amount_cents || entry.provider.id !== queued.provider_package_id
    || entry.provider.fingerprint !== queued.provider_fingerprint) {
    throw new Error('calendar_order_package_changed');
  }
  return {
    state: 'calendar_package_reviewed',
    checkoutSessionId: receipt.checkout_session_id,
    packageId: entry.provider.id,
    durationMonths: 24,
    connections: entry.connections,
    credits: entry.provider.credits,
    readOnly: true,
    mayDispatch: false,
  };
}
