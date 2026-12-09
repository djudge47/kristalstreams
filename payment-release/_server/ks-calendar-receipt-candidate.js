import { twentyFourMonthPricesCents } from '../../_shared/ks-24-month-checkout.js';
import { verifySettledPaidIntent } from './ks-paid-settlement.js';

// Rehearsal candidate. The caller must supply a verified server-side binding
// and a freshly retrieved Stripe session with the PaymentIntent and charge expanded.
export async function recordCalendarReceiptCandidate({ session, binding, db }) {
  if (!binding || binding.livemode !== true || !/^cs_live_[A-Za-z0-9]{1,192}$/.test(binding.sessionId || '')
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(binding.userId || '')
    || !Number.isInteger(binding.connections) || binding.connections < 1 || binding.connections > 5
    || binding.durationMonths !== 24 || binding.amountCents !== twentyFourMonthPricesCents[binding.connections - 1]) {
    throw new Error('calendar_checkout_binding_required');
  }
  const { sessionId, userId, connections, durationMonths, amountCents } = binding;
  const intentId = session?.payment_intent?.id;
  const metadata = session?.metadata;
  if (session?.id !== sessionId || session.livemode !== true || session.client_reference_id !== userId
    || session.mode !== 'payment' || session.status !== 'complete' || session.payment_status !== 'paid'
    || session.currency !== 'usd' || session.amount_subtotal !== amountCents || session.amount_total !== amountCents
    || metadata?.user_id !== userId || metadata?.duration_months !== '24' || metadata?.connections !== String(connections)
    || !/^pi_[A-Za-z0-9]{1,192}$/.test(intentId || '')) {
    throw new Error('calendar_checkout_binding_mismatch');
  }
  verifySettledPaidIntent(session, { intentId, cents: amountCents, livemode: true }, true);

  const { rows } = await db.query(
    'select public.ks_record_calendar_checkout($1,$2,$3,$4,$5,$6,$7) as result',
    [sessionId, intentId, userId, connections, durationMonths, amountCents, 'usd'],
  );
  const result = rows[0]?.result;
  if (result?.payment_recorded !== true || result.order_queued !== true || result.duration_months !== durationMonths
    || result.activation_performed !== false || typeof result.replayed !== 'boolean'
    || !/^[1-9][0-9]{0,14}$/.test(result.provider_package_id || '')) {
    throw new Error('calendar_receipt_requires_review');
  }
  return result;
}
