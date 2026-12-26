# Expired confirmation recovery — isolated preview

Base: production commit d57747aba500918c1410654534fd30670a32706b.
Existing production confirmation sender is unchanged; its 23-hour automatic retry window remains enforced.
This candidate does not register a route, scheduler, production database adapter or real mail transport.

Run from repository root with Node 24:
```sh
node payment-release/scripts/test-ks-confirmation-recovery-preview.mjs
node payment-release/scripts/test-ks-live-confirmation-sender.mjs
```

Preview uses synthetic payment/recipient/approval data and an on-disk SQLite fixture with a unique checkout constraint.
The recovery requires an explicit, short-lived, order-bound operator review of the original provider history.
No prior acceptance may be found, and current payment settlement, order completion, verified owner,
CRM linkage, login eligibility, limits, and expiration must agree. The payment and record are rechecked.
Only the frozen, credential-free dashboard notification is eligible—not a new line, renewal, payment or credential reveal.
One durable claim precedes the transport side effect. A lost provider response or receipt write locks the claim
for manual reconciliation; it never authorizes another send, including after restart. A recorded provider acceptance
is not proof of inbox delivery. Absence from provider history is not proof that the historic email never reached a recipient.

## Production integration remains locked

Before a production release, implement and verify a dedicated, least-privilege database adapter with:
- server-side verified original checkout, active CRM/profile/portal linkage, verified recipient and immutable outbox evidence;
- authenticated operator approval, expiry, and exact subject/body/recipient binding to the review digest;
- atomic locked revalidation, unique per-checkout recovery reservation, and append-only audit with immutable original attempt history;
- receipt persistence and separate reconciliation of uncertain claims, without automatic resends or timestamp resets;
- no public route, no generic send interface, no payment/provisioning/provider credential access by the notification dispatcher;
- synthetic database/integration rehearsal including concurrency, crash recovery, and rejection of expired/stale approval.

The actual Resend account/key and invoice status must be reviewed before approval of a live notification.
A separate operator approval is required for any production adapter/deployment, and again for the specific live email.
No live provider request, email, Stripe transaction, reseller allocation, or production database write is part of this preview.
