# Automatic paid confirmation retry candidate

Base production revision 9308c3bcdd32e4c1e6eead97a9fcc15e641bbe1c.

The existing signed Stripe receipt webhook wakes the automatic new-service worker.
The worker previously returned notification_pending after a failed confirmation
but claim_next excluded all previously claimed orders. This candidate changes
that existing gateway and worker, with no extra runtime route, email template,
operator UI or provider operation. New orders keep priority; eligible completed
orders with an unsent outbox get a notification-only claim, throttled to five
minutes. The existing sender independently verifies settlement and ownership,
uses the frozen payload and same deterministic provider idempotency key, and
rejects attempts outside its 23-hour window. The historical expired attempt is
not eligible. No expiry, provider receipt or timestamps are reset.

Local synthetic test results: seven scheduler worker cases; native PostgreSQL
15.14 checked eligibility, concurrent exclusion, backoff, expired and already
accepted exclusion, fresh new-order regression, locked state and identity. No
external payment, provider or mail traffic.

This is a review candidate, not an applied database migration or a running
deployment. The existing automatic control, payment gate and grants are not
changed. Release requires verifying a persistent retry trigger, a complete
preview build and matching migration/worker compatibility. The current
webhook wakes processing on an eligible receipt, but no recurring scheduler is
verified. The failed historical confirmation must not be automatically resent.
Renewal and credential-preserving trial conversion are not implemented by this
change. Keep public paid checkout closed until the end-to-end acceptance checks
and explicit production authorization are complete.
