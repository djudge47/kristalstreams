import { recordVerifiedLiveReceipt } from './ks-live-receipt-candidate.js';

// Offline integration core only. No route registration or live secrets.
// Production adapter must supply raw request bytes and official Stripe SDK.
const result = (status, code) => ({ status, body: { code } });
const supported = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
export function createLiveWebhookCandidate({ enabled = false, stripe, signingSecret, bindings, admin, renewalHandoff } = {}) {
  return async ({ method, rawBody, signature } = {}) => {
    if (enabled !== true) return result(503, 'webhook_locked');
    if (method !== 'POST') return result(405, 'method_not_allowed');
    if (!Buffer.isBuffer(rawBody) || !rawBody.length || rawBody.length > 1024 * 1024 ||
        typeof signature !== 'string' || !signature || signature.length > 8192 ||
        typeof signingSecret !== 'string' || !signingSecret.startsWith('whsec_')) return result(400, 'invalid_request');
    let event;
    try {
      event = await stripe.webhooks.constructEventAsync(rawBody, signature, signingSecret, 300);
    } catch { return result(400, 'invalid_signature'); }
    if (event?.livemode !== true || event.account || event.context || !/^evt_[A-Za-z0-9]+$/.test(event.id || '')) {
      return result(400, 'invalid_event_environment');
    }
    if (!supported.has(event.type)) return result(200, 'event_ignored');
    const object = event.data?.object;
    if (object?.object !== 'checkout.session' || object.livemode !== true || !/^cs_live_[A-Za-z0-9]+$/.test(object.id || '')) {
      return result(400, 'invalid_session_reference');
    }
    try {
      // Do not trust payment status, pricing or customer data from event snapshot.
      const binding = await bindings.load(object.id);
      if (!binding || binding.sessionId !== object.id || binding.livemode !== true) return result(503, 'binding_requires_review');
      const session = await stripe.checkout.sessions.retrieve(object.id, { expand: ['payment_intent.latest_charge'] });
      if (session?.id !== object.id || session.livemode !== true) return result(503, 'session_requires_review');
      if (event.type === 'checkout.session.completed' && session.status === 'complete' && session.payment_status === 'unpaid') {
        return result(200, 'awaiting_async_payment');
      }
      // Explicit v2 renewal path never wakes the new-service worker.
      if (binding.kind === 'renewal') {
        if (typeof renewalHandoff !== 'function') return result(503, 'renewal_receipt_locked');
        const handoff = await renewalHandoff({ session, binding, admin });
        if (!['renewal_receipt_recorded','renewal_review_required'].includes(handoff?.code)) {
          return result(503, 'payment_requires_review');
        }
        return result(200, handoff.code);
      }
      // Existing RPC owns durable receipt/queue idempotency. Never dispatch XUI.
      await recordVerifiedLiveReceipt({ session, binding, admin });
      return result(200, 'receipt_recorded');
    } catch { return result(503, 'payment_requires_review'); }
  };
}

