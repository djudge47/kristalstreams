import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import Stripe from 'stripe';
import { createTwentyFourMonthSandboxWebhook } from '../_server/ks-24-month-sandbox-webhook.js';

const [sessionId, ...extra] = process.argv.slice(2);
const userId = '11111111-1111-4111-8111-111111111111';
const signingSecret = process.env.KS_SANDBOX_STRIPE_LISTEN_SECRET;
if (!/^cs_test_[A-Za-z0-9]+$/.test(sessionId || '') || extra.length
  || !/^whsec_[A-Za-z0-9]+$/.test(signingSecret || '')) {
  throw new Error('Supply a test session ID and the Stripe CLI listener signing secret.');
}

const run = promisify(execFile);
const stripeCommand = process.platform === 'win32' ? 'stripe.exe' : 'stripe';
async function retrieveTestSession(id, { expand }) {
  if (id !== sessionId) throw new Error('Unexpected sandbox session.');
  try {
    const { stdout } = await run(stripeCommand, [
      'get', `/v1/checkout/sessions/${id}`, '--expand', expand[0], '--color', 'off',
    ], { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true });
    const result = JSON.parse(stdout);
    if (result.id !== id || result.livemode !== false) throw new Error('Unexpected Stripe response.');
    return result;
  } catch {
    throw new Error('Stripe CLI could not read this test session. Check that it is signed in to the Kristal Streams sandbox.');
  }
}

const initialSession = await retrieveTestSession(sessionId, { expand: ['payment_intent.latest_charge'] });
if (initialSession.status !== 'open' || initialSession.payment_status !== 'unpaid') {
  throw new Error('This test checkout is no longer open and unpaid.');
}
const { PGlite } = await import(process.env.KS_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const { webhooks } = new Stripe('sk_test_LOCAL_SIGNATURE_VERIFICATION_ONLY');
const stripe = { webhooks, checkout: { sessions: { retrieve: retrieveTestSession } } };
const binding = { sessionId, userId, connections: 1, durationMonths: 24, amountCents: 17000, livemode: false };
const handle = createTwentyFourMonthSandboxWebhook({
  enabled: true, stripe, signingSecret, db,
  bindings: { load: async id => id === sessionId ? binding : null },
});

const server = createServer(async (request, response) => {
  const reply = (status, body) => response
    .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    .end(JSON.stringify(body));
  if (request.url !== '/stripe/webhook') return reply(404, { code: 'not_found' });
  if (request.method !== 'POST') return reply(405, { code: 'method_not_allowed' });
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 1024 * 1024) return reply(413, { code: 'body_too_large' });
      chunks.push(chunk);
    }
    const result = await handle({
      method: request.method,
      rawBody: Buffer.concat(chunks),
      signature: request.headers['stripe-signature'],
    });
    if (result.body.code === 'receipt_recorded') {
      const { rows } = await db.query('select count(*)::integer as count from public.ks_24_month_sandbox_receipts');
      console.log(`Sandbox payment verified. Receipt count: ${rows[0].count}.`);
    }
    return reply(result.status, result.body);
  } catch {
    return reply(503, { code: 'sandbox_receipt_unavailable' });
  }
});

try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)');
  await db.query('insert into auth.users values ($1)', [userId]);
  await db.exec(await readFile(new URL('../sql/ks-24-month-sandbox-receipt-candidate.sql', import.meta.url), 'utf8'));
  await db.exec('set role service_role');
  server.listen(4243, '127.0.0.1');
  await once(server, 'listening');
  console.log('Sandbox receipt listener ready at http://127.0.0.1:4243/stripe/webhook.');
  console.log('Receipts stay in memory. Press Ctrl+C to close the listener and discard them.');
  await new Promise(resolve => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
} finally {
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await db.close();
}
