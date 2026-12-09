import { recordTwentyFourMonthSandboxReceipt } from './ks-24-month-sandbox-receipt.js';

const reply = (status, code) => ({ status, body: { code } });
const paidSessionEvents = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);

// Explicitly enabled only by an isolated sandbox adapter with its own binding store.
export function createTwentyFourMonthSandboxWebhook({ enabled = false, stripe, signingSecret, bindings, db } = {}) {
  return async ({ method, rawBody, signature } = {}) => {
    if (enabled !== true) return reply(503, 'webhook_locked');
    if (method !== 'POST') return reply(405, 'method_not_allowed');
    if (!Buffer.isBuffer(rawBody) || !rawBody.length || rawBody.length > 1024 * 1024
      || typeof signature !== 'string' || !signature || signature.length > 8192
      || typeof signingSecret !== 'string' || !signingSecret.startsWith('whsec_')) {
      return reply(400, 'invalid_request');
    }

    let event;
    try {
      event = await stripe.webhooks.constructEventAsync(rawBody, signature, signingSecret, 300);
    } catch {
      return reply(400, 'invalid_signature');
    }
    if (event?.livemode !== false || event.account || event.context || !/^evt_[A-Za-z0-9]+$/.test(event.id || '')) {
      return reply(400, 'invalid_event_environment');
    }
    if (!paidSessionEvents.has(event.type)) return reply(200, 'event_ignored');

    const reference = event.data?.object;
    if (reference?.object !== 'checkout.session' || reference.livemode !== false
      || !/^cs_test_[A-Za-z0-9]+$/.test(reference.id || '')) {
      return reply(400, 'invalid_session_reference');
    }

    try {
      const binding = await bindings.load(reference.id);
      if (binding == null) return reply(200, 'event_ignored');
      if (binding.sessionId !== reference.id || binding.livemode !== false || binding.durationMonths !== 24) {
        return reply(503, 'binding_requires_review');
      }
      const session = await stripe.checkout.sessions.retrieve(reference.id, { expand: ['payment_intent.latest_charge'] });
      if (session?.id !== reference.id || session.livemode !== false) return reply(503, 'session_requires_review');
      if (event.type === 'checkout.session.completed' && session.status === 'complete' && session.payment_status === 'unpaid') {
        return reply(200, 'awaiting_async_payment');
      }
      await recordTwentyFourMonthSandboxReceipt({ session, binding, db });
      return reply(200, 'receipt_recorded');
    } catch {
      return reply(503, 'payment_requires_review');
    }
  };
}
