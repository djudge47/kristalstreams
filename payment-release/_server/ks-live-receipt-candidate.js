import { validatePaidSession } from './ks-payment-validation.js';
import { verifySettledPaidIntent } from './ks-paid-settlement.js';

// Offline candidate: no HTTP handler, Stripe client, provider client or deployment wiring.
// The caller must authenticate the webhook, obtain the immutable server-side checkout
// binding and retrieve the session from Stripe with payment_intent.latest_charge expanded.
export async function recordVerifiedLiveReceipt({ session, binding, admin }) {
  if (!binding || binding.livemode !== true || !/^cs_live_[A-Za-z0-9]+$/.test(binding.sessionId || '') ||
      binding.sessionId !== session?.id || !binding.userId || session.client_reference_id !== binding.userId) {
    throw new Error('live_checkout_binding_required');
  }
  const p = validatePaidSession(session, true, binding.userId);
  if (p.tier !== binding.tier || p.connections !== binding.connections || p.cents !== binding.cents ||
      p.days !== binding.days || p.interval !== binding.interval) throw new Error('live_checkout_binding_mismatch');
  verifySettledPaidIntent(session, p, true);
  const { data, error } = await admin.rpc('ks_record_paid_checkout', {
    p_session_id: p.sessionId, p_payment_intent_id: p.intentId, p_user_id: p.userId,
    p_livemode: true, p_tier: p.tier, p_connections: p.connections,
    p_duration_days: p.days, p_amount_cents: p.cents, p_currency: 'usd',
  });
  if (error || data?.ok !== true || data.payment_recorded !== true || data.test_mode !== false ||
      data.activated !== false || data.provider_activated !== false || data.order_queued !== true ||
      data.receipt_reference !== p.sessionId || data.account_id !== p.userId ||
      !['awaiting_activation','requires_review','setup_complete'].includes(data.order_status)) {
    throw new Error('payment_recording_requires_review_do_not_pay_again');
  }
  return { paymentRecorded: true, orderStatus: data.order_status, activationPerformed: false };
}
