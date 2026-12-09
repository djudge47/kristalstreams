import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { recordTwentyFourMonthSandboxReceipt as record } from '../_server/ks-24-month-sandbox-receipt.js';

const { PGlite } = await import(process.env.KS_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const userId = '11111111-1111-4111-8111-111111111111';

function fixture(connections, amountCents) {
  const sessionId = 'cs_test_Receipt' + connections;
  const intentId = 'pi_Receipt' + connections;
  const binding = { sessionId, userId, connections, amountCents, durationMonths: 24, livemode: false };
  const session = {
    id: sessionId, livemode: false, client_reference_id: userId, mode: 'payment',
    status: 'complete', payment_status: 'paid', currency: 'usd',
    amount_subtotal: amountCents, amount_total: amountCents,
    metadata: { user_id: userId, duration_months: '24', connections: String(connections) },
    payment_intent: {
      id: intentId, livemode: false, status: 'succeeded', currency: 'usd',
      amount: amountCents, amount_received: amountCents,
      latest_charge: {
        id: 'ch_Receipt' + connections, livemode: false, payment_intent: intentId,
        amount: amountCents, currency: 'usd', paid: true, captured: true,
        refunded: false, amount_refunded: 0, disputed: false,
      },
    },
  };
  return { session, binding, db };
}

try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users (id uuid primary key)');
  await db.query('insert into auth.users values ($1)', [userId]);
  await db.exec(await readFile(new URL('../sql/ks-24-month-sandbox-receipt-candidate.sql', import.meta.url), 'utf8'));
  await db.exec('set role service_role');
  for (const [index, cents] of [17000, 29500, 42500, 55000, 67500].entries()) {
    const input = fixture(index + 1, cents);
    const expected = { paymentRecorded: true, sandbox: true, activationPerformed: false };
    assert.deepEqual(await Promise.all([record(input), record(input)]), [expected, expected]);
  }

  for (const change of [
    input => { input.session.livemode = true; },
    input => { input.session.metadata.duration_months = '730'; },
    input => { input.session.amount_total -= 1; },
    input => { input.session.client_reference_id = 'another-user'; },
    input => { input.session.payment_status = 'unpaid'; },
    input => { input.session.payment_intent.latest_charge.refunded = true; },
  ]) {
    const input = fixture(2, 29500);
    change(input);
    input.db = { query: () => assert.fail('Rejected payment reached the database') };
    await assert.rejects(() => record(input), /sandbox_checkout_binding_mismatch|settled_payment_required/);
  }

  const conflict = fixture(2, 29500);
  conflict.binding.sessionId = conflict.session.id = 'cs_test_ConflictingReceipt';
  await assert.rejects(() => record(conflict), /sandbox_receipt_binding_conflict/);
  const { rows } = await db.query('select count(*)::integer as count from public.ks_24_month_sandbox_receipts');
  assert.equal(rows[0].count, 5);
  console.log('PASS: five sandbox receipts, concurrent replay, invalid settlement rejection, and immutable receipt conflicts.');
} finally {
  await db.close();
}
