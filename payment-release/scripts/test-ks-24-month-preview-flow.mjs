// Fixture-only regression covering the hosted preview request through webhook receipt recording.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Stripe from 'stripe';
import { createTwentyFourMonthSandboxCheckout } from '../../_server/ks-24-month-sandbox-checkout-route.js';
import { createTwentyFourMonthSandboxWebhook } from '../_server/ks-24-month-sandbox-webhook.js';

const { PGlite } = await import(process.env.KS_PGLITE_MODULE || '@electric-sql/pglite');
const owner = '11111111-1111-4111-8111-111111111111';
const host = 'kristalstreams-fixture.vercel.app';
const origin = 'https://' + host;
const signingSecret = 'whsec_OFFLINE_FIXTURE_ONLY';
const sdk = new Stripe('sk_test_OfflineFixtureOnly');
const sessions = new Map();
const bindings = new Map();
const db = new PGlite();
const openCheckout = createTwentyFourMonthSandboxCheckout({
  env: { VERCEL_ENV: 'preview', VERCEL_URL: host, KS_24_MONTH_STRIPE_SANDBOX_KEY: 'sk_test_OfflineFixtureOnly' },
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: {
    id: owner, email_confirmed_at: '2026-01-01', email: 'djudge47@gmail.com',
  } } }) } }),
  createStripe: () => ({ checkout: { sessions: { create: async (payload) => {
    const id = 'cs_test_Preview' + payload.metadata.connections;
    const cents = payload.line_items[0].price_data.unit_amount;
    const session = {
      id, url: 'https://checkout.stripe.com/g/pay/' + id, livemode: false, mode: payload.mode,
      status: 'open', payment_status: 'unpaid', metadata: payload.metadata,
      client_reference_id: payload.client_reference_id, amount_total: cents, amount_subtotal: cents,
      currency: payload.line_items[0].price_data.currency,
      total_details: { amount_tax: payload.automatic_tax.enabled ? 1 : 0 },
    };
    sessions.set(id, session);
    return session;
  } } } }),
});
const webhook = createTwentyFourMonthSandboxWebhook({
  enabled: true, signingSecret, db,
  stripe: { webhooks: sdk.webhooks, checkout: { sessions: { retrieve: async id => sessions.get(id) } } },
  bindings: { load: async id => bindings.get(id) },
});

try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users (id uuid primary key)');
  await db.query('insert into auth.users values ($1)', [owner]);
  await db.exec(await readFile(new URL('../sql/ks-24-month-sandbox-receipt-candidate.sql', import.meta.url), 'utf8'));
  await db.exec('set role service_role');

  const prices = [17000, 29500, 42500, 55000, 67500];
  for (const [i, cents] of prices.entries()) {
    const connections = i + 1;
    const response = {
      setHeader() {},
      status(code) { this.code = code; return this; },
      json(body) { return { status: this.code, body }; },
    };
    const opened = await openCheckout({
      method: 'POST',
      headers: { origin, authorization: 'Bearer local-admin-fixture' },
      body: { connections, requestId: '22222222-2222-4222-8222-22222222222' + connections },
    }, response);
    const id = 'cs_test_Preview' + connections;
    assert.deepEqual(opened, { status: 200, body: { url: 'https://checkout.stripe.com/g/pay/' + id, sandbox: true } });
    const session = sessions.get(id);
    const { metadata } = session;
    assert.equal(metadata.purpose, 'ks_24_month_sandbox_review');
    assert.equal(metadata.user_id, owner);
    assert.equal(metadata.connections, String(connections));
    assert.equal(metadata.duration_months, '24');
    bindings.set(id, { sessionId: id, userId: owner, connections, durationMonths: 24, amountCents: cents, livemode: false });

    const intentId = 'pi_Preview' + connections;
    sessions.set(id, {
      ...session, status: 'complete', payment_status: 'paid',
      payment_intent: {
        id: intentId, livemode: false, status: 'succeeded', currency: 'usd', amount: cents, amount_received: cents,
        latest_charge: { id: 'ch_Preview' + connections, payment_intent: intentId, livemode: false, amount: cents,
          currency: 'usd', paid: true, captured: true, refunded: false, amount_refunded: 0, disputed: false },
      },
    });
    const rawBody = Buffer.from(JSON.stringify({
      id: 'evt_Preview' + connections, type: 'checkout.session.completed', livemode: false,
      data: { object: { id, object: 'checkout.session', livemode: false } },
    }));
    const signature = sdk.webhooks.generateTestHeaderString({ payload: rawBody.toString(), secret: signingSecret });
    const request = { method: 'POST', rawBody, signature };
    const expected = { status: 200, body: { code: 'receipt_recorded' } };
    assert.deepEqual(await webhook(request), expected);
    assert.deepEqual(await webhook(request), expected);
  }

  const { rows } = await db.query('select connections, amount_cents, duration_months from public.ks_24_month_sandbox_receipts order by connections');
  assert.deepEqual(rows, prices.map((amount_cents, i) => ({ connections: i + 1, amount_cents, duration_months: 24 })));
  console.log('PASS: all five website checkout selections created exactly one isolated test receipt after a signed webhook replay.');
} finally {
  await db.close();
}
