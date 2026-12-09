import { verifySettledPaidIntent } from './ks-paid-settlement.js';
import { twentyFourMonthPricesCents } from '../../_shared/ks-24-month-checkout.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Call only with an immutable server-side binding and a freshly retrieved
// sandbox Stripe session expanded through payment_intent.latest_charge.
export async function recordTwentyFourMonthSandboxReceipt({ session, binding, db }) {
  if (!binding || binding.livemode !== false || !/^cs_test_[A-Za-z0-9]+$/.test(binding.sessionId || '')
    || !uuid.test(binding.userId || '') || !Number.isInteger(binding.connections)
    || binding.connections < 1 || binding.connections > 5 || binding.durationMonths !== 24
    || binding.amountCents !== twentyFourMonthPricesCents[binding.connections - 1]) {
    throw new Error('sandbox_checkout_binding_required');
  }

  const { sessionId, userId, connections, durationMonths, amountCents } = binding;
  const metadata = session?.metadata;
  const intentId = session?.payment_intent?.id;
  if (session?.id !== sessionId || session.livemode !== false || session.client_reference_id !== userId
    || session.mode !== 'payment' || session.status !== 'complete' || session.payment_status !== 'paid'
    || session.currency !== 'usd' || session.amount_subtotal !== amountCents || session.amount_total !== amountCents
    || metadata?.user_id !== userId || metadata?.duration_months !== String(durationMonths)
    || metadata?.connections !== String(connections) || !/^pi_[A-Za-z0-9]+$/.test(intentId || '')) {
    throw new Error('sandbox_checkout_binding_mismatch');
  }
  verifySettledPaidIntent(session, { intentId, cents: amountCents, livemode: false }, false);

  const values = [sessionId, intentId, userId, durationMonths, connections, amountCents];
  await db.query(`insert into public.ks_24_month_sandbox_receipts
    (checkout_session_id, payment_intent_id, user_id, duration_months, connections, amount_cents, currency)
    values ($1, $2, $3, $4, $5, $6, 'usd') on conflict do nothing`, values);
  // Read after the insert so concurrent retries see the winning committed row.
  const { rows } = await db.query(`select 1 from public.ks_24_month_sandbox_receipts
    where checkout_session_id = $1 and payment_intent_id = $2 and user_id = $3
      and duration_months = $4 and connections = $5 and amount_cents = $6
      and currency = 'usd' and not livemode`, values);
  if (rows.length !== 1) throw new Error('sandbox_receipt_binding_conflict');

  return { paymentRecorded: true, sandbox: true, activationPerformed: false };
}
