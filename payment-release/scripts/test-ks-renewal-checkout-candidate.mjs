import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenewalCheckoutCandidate } from '../_server/ks-renewal-checkout-candidate.js';
const now = Date.parse('2026-12-22T08:00:00Z');
const owner = 'a0000000-0000-4000-8000-000000000001';
const customerId = 'a0000000-0000-4000-8000-000000000002';
const request = 'a0000000-0000-4000-8000-000000000003';
function fixture() {
  let writes = 0, creates = 0, session, row;
  const customer = { id: customerId, external_id: 123, username: 'fictional_customer', trial: false,
    package_name: '1 month + 1 connection', connections_allowed: 1, monthly_price: 20,
    expiration_at: '2027-01-22T08:00:00Z', payment_status: 'paid' };
  const snapshot = { checkedAt: new Date(now).toISOString(),
    line: { id: 123, username: customer.username, resellerId: 5, packageId: 10,
      expiresAt: customer.expiration_at, connections: 1, bouquetIds: [1, 60, 63],
      enabled: true, adminEnabled: true, trial: false },
    account: { id: 5, credits: 100 },
    packages: [{ id: '10', name: customer.package_name, maxConnections: 1,
      paid: { count: 1, unit: 'months', credits: 1 }, trial: null, issues: [], bouquets: [1, 60, 63] }] };
  const args = {
    body: { plan: 'bronze', connections: 1, interval: 'monthly', price: 20,
      purchaseKind: 'renewal', checkoutRequestId: request, renewalCustomerId: customerId },
    user: { id: owner, email: 'fictional@example.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', is_anonymous: false },
    context: { environment: 'production', live: true, receiptOnlyLive: true,
      admin: { rpc: async (name, p) => {
        writes++;
        if (name === 'ks_reserve_live_service_checkout_request') {
          assert.equal(p.p_customer, customerId);
          row ??= { user_id: owner, request_id: request, livemode: true, tier: 'bronze',
            connections: 1, duration_days: 30, amount_cents: 2000, currency: 'usd', kind: 'renewal',
            return_origin: 'https://kristalstream.com', customer_email: args.user.email, binding_version: 2,
            renewal_customer_id: customerId, renewal_external_id: args.fixtureExternalId ?? 123, created_epoch: now / 1000,
            expires_epoch: now / 1000 + 3600, checkout_session_id: null };
          return { data: row };
        }
        assert.equal(name, 'ks_bind_live_checkout_request');
        row = { ...row, checkout_session_id: p.p_session_id, bound_at: new Date(now).toISOString() };
        return { data: { request: row, intent: { checkout_session_id: p.p_session_id,
          user_id: owner, kind: 'renewal', new_service_attested: false,
          source: 'authenticated_checkout', captured_at: row.bound_at } } };
      } }, stripe: { checkout: { sessions: {
        create: async (p, o) => {
          creates++; assert.match(o.idempotencyKey, /^ks_checkout_live_v2_/);
          session = { ...p, id: 'cs_live_FixtureOnly', livemode: true, currency: 'usd',
            amount_subtotal: 2000, amount_total: 2000, status: 'open', payment_status: 'unpaid',
            url: 'https://checkout.stripe.com/fixture-only' };
          return session;
        },
        retrieve: async () => session,
      } } } },
    origin: 'https://www.kristalstream.com', env: { KS_RENEWAL_CHECKOUT_ENABLED: 'true',
      KS_CHECKOUT_INTENT_ENABLED: 'true', KS_RENEWAL_RECEIPT_HANDOFF_ENABLED: 'true',
      KS_LIVE_RECEIPT_WEBHOOK_ENABLED: 'true', KS_LIVE_RECEIPT_ONLY_ENABLED: 'true',
      KS_LIVE_PAYMENTS_ENABLED: 'false', VERCEL_ENV: 'production' },
    now: () => now, verifyReady: async () => true,
    resolveOwnedService: async () => ({ userId: owner, approved: true, customer }),
    readProviderSnapshot: async () => snapshot,
  };
  return { args, customer, snapshot, counts: () => ({ writes, creates }) };
}
test('binds exact fictional service and reuses the session on retry', async () => {
  const f = fixture();
  const first = await createRenewalCheckoutCandidate(f.args);
  assert.equal(first.reference, 'cs_live_FixtureOnly');
  f.args.body.checkoutReference = first.reference;
  assert.deepEqual(await createRenewalCheckoutCandidate(f.args), first);
  assert.equal(f.counts().creates, 1);
});
for (const [name, change] of [
  ['disabled', f => delete f.args.env.KS_RENEWAL_CHECKOUT_ENABLED],
  ['receipt handoff locked', f => delete f.args.env.KS_RENEWAL_RECEIPT_HANDOFF_ENABLED],
  ['missing readiness', f => delete f.args.verifyReady],
  ['readiness denied', f => f.args.verifyReady = async () => false],
  ['readiness revoked after reads', f => { let n = 0; f.args.verifyReady = async () => ++n === 1; }],
  ['foreign owner', f => f.args.resolveOwnedService = async () => ({ userId: customerId, approved: true, customer: f.customer })],
  ['unconfirmed email', f => delete f.args.user.email_confirmed_at],
  ['unexpected client authority', f => f.args.body.externalId = 123],
  ['custom price', f => f.customer.monthly_price = 17],
  ['wrong provider line', f => f.snapshot.line.id = 124],
  ['saved price changed during provider read', f => f.args.readProviderSnapshot = async () => { f.customer.monthly_price = 17; return f.snapshot; }],
  ['stale provider snapshot', f => f.snapshot.checkedAt = new Date(now - 30000).toISOString()],
  ['insufficient credits', f => f.snapshot.account.credits = 0],
  ['unverified channel group', f => f.snapshot.line.bouquetIds.push(99)],
  ['expiry mismatch', f => f.customer.expiration_at = '2027-02-22T08:00:00Z'],
  ['expired line', f => { f.snapshot.line.expiresAt = f.customer.expiration_at = '2026-12-21T08:00:00Z'; }],
  ['wrong origin', f => f.args.origin = 'https://other.example.invalid'],
]) {
  test(name + ' cannot reserve or create a payable session', async () => {
    const f = fixture(); change(f);
    await assert.rejects(() => createRenewalCheckoutCandidate(f.args));
    assert.deepEqual(f.counts(), { writes: 0, creates: 0 });
  });
}

test('a changed DB external binding cannot create a Stripe session', async () => {
  const f = fixture(); f.args.fixtureExternalId = 124;
  await assert.rejects(() => createRenewalCheckoutCandidate(f.args));
  assert.deepEqual(f.counts(), { writes: 1, creates: 0 });
});
