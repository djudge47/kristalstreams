// Isolated candidate: no registered route, scheduler, network transport or production store.
import { createHash } from 'node:crypto';
import { validatePaidSession } from './ks-payment-validation.js';
import { verifySettledPaidIntent } from './ks-paid-settlement.js';

const WINDOW_MS = 23 * 3600000;
const REVIEW_MS = 10 * 60000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION = /^cs_live_[A-Za-z0-9]{1,180}$/;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function validRecord(r, p, now) {
  return r?.sessionId === p.sessionId && r.ownerId === p.userId &&
    r.intentId === p.intentId && r.amountCents === p.cents &&
    r.tier === p.tier && r.connections === p.connections &&
    r.orderState === 'setup_complete' && r.loginEligible === true &&
    r.linkVerified === true && r.originalAccepted === false &&
    r.originalAttemptAt !== null && Number.isFinite(Date.parse(r.originalAttemptAt)) &&
    Date.parse(r.originalAttemptAt) <= now - WINDOW_MS &&
    Number.isFinite(Date.parse(r.expiresAt)) && Date.parse(r.expiresAt) > now &&
    typeof r.recipient === 'string' && r.recipient.length <= 254 &&
    EMAIL.test(r.recipient) && r.recipient === r.verifiedRecipient;
}

function message(r) {
  return Object.freeze({
    from: 'Kristal Streams <noreply@kristalstream.com>',
    to: Object.freeze([r.recipient]),
    subject: 'Your Kristal Streams service is ready',
    text: [
      'Your Kristal Streams streaming service is ready.',
      'Package: ' + r.tier,
      'Connections: ' + r.connections,
      'Payment recorded: USD ' + (r.amountCents / 100).toFixed(2),
      'Service expiration (UTC): ' + new Date(r.expiresAt).toISOString(),
      'Sign in to your secure dashboard to retrieve your streaming login:',
      'https://www.kristalstream.com/dashboard',
      'Do not pay again for this order.',
      'Need help? https://www.kristalstream.com/support'
    ].join('\n')
  });
}

export function recoveryReviewDigest(record) {
  // Approval binds to the exact payment, service state, recipient and canonical notice.
  return digest([record.sessionId, record.ownerId, record.intentId, record.amountCents,
    record.tier, record.connections, record.originalAttemptAt, record.expiresAt,
    record.orderState, record.loginEligible, record.linkVerified, record.originalAccepted,
    record.verifiedRecipient, message(record)]);
}

function validReview(review, record, now) {
  return review?.approved === true &&
    review?.providerSearchReviewed === true &&
    review?.originalAcceptanceFound === false &&
    typeof review.approverId === 'string' && review.approverId.length > 0 &&
    review.digest === recoveryReviewDigest(record) &&
    Number.isFinite(Date.parse(review.approvedAt)) &&
    Date.parse(review.approvedAt) <= now &&
    now - Date.parse(review.approvedAt) < REVIEW_MS;
}

// Contract: store.read returns a verified binding + privileged review; claim must atomically
// revalidate both and durably reserve a unique session before the external side effect.
// finish stores acceptance; uncertain is terminal for automatic sends. No reset/retry API.
function createRecovery({ enabled, store, payments, transport, now = Date.now }) {
  return async sessionId => {
    if (!enabled())
      return { status: 'locked' };
    if (!SESSION.test(sessionId || '')) return { status: 'invalid' };
    let claim;
    try {
      const initial = await store.read(sessionId);
      if (initial?.recoveryState) return { status: initial.recoveryState === 'accepted' ? 'accepted' : 'requires_review' };
      const check = async () => {
        const raw = await payments.retrieve(sessionId, { expand: ['payment_intent.latest_charge'] });
        const paid = validatePaidSession(raw, true, initial?.record?.ownerId);
        verifySettledPaidIntent(raw, paid, true);
        if (raw.client_reference_id !== paid.userId || paid.sessionId !== sessionId) throw Error('binding');
        return paid;
      };
      const paid = await check();
      if (!validRecord(initial?.record, paid, now()) || !validReview(initial.review, initial.record, now()))
        return { status: 'requires_review' };
      const freshPaid = await check();
      const fresh = await store.read(sessionId);
      if (fresh?.recoveryState || !validRecord(fresh?.record, freshPaid, now()) ||
          !validReview(fresh.review, fresh.record, now()) ||
          recoveryReviewDigest(fresh.record) !== recoveryReviewDigest(initial.record))
        return { status: 'requires_review' };
      claim = await store.claim(sessionId, fresh.review.digest, now());
      if (!claim?.claimed || claim.digest !== fresh.review.digest) return { status: 'requires_review' };
      if (!enabled()) throw Error('recovery_locked');
      const result = await transport.send({ payload: message(fresh.record),
        idempotencyKey: 'ks-confirmation-recovery/v1/' + sessionId });
      if (typeof result?.id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(result.id))
        throw Error('acceptance_unknown');
      if (await store.finish(sessionId, claim.claimId, result.id) !== true) throw Error('ack_unknown');
      return { status: 'accepted' };
    } catch {
      if (claim?.claimed) {
        try { await store.uncertain(sessionId, claim.claimId); } catch { /* claim remains locked */ }
      }
      return { status: 'requires_review' };
    }
  };
}

export function createConfirmationRecoveryPreview({env={}, ...deps}={}) {
  return createRecovery({...deps,enabled:()=>env.VERCEL_ENV==='preview' && env.KS_CONFIRMATION_RECOVERY_FIXTURE==='true'});
}
// Not registered on any route. A separate release must wire the authenticated operator.
export function recoveryIntegrationEnabled(env) {
  return env.VERCEL_ENV==='production' && env.KS_CONFIRMATION_RECOVERY_ENABLED==='true' &&
    env.KS_LIVE_EMAIL_ENABLED==='true' && env.KS_LIVE_PAYMENTS_ENABLED==='false';
}
export function createConfirmationRecoveryIntegration({env={}, ...deps}={}) {
  return createRecovery({...deps,enabled:()=>recoveryIntegrationEnabled(env)});
}
