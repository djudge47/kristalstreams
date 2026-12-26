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

## Integration candidate (second pass)

Added `ks-confirmation-recovery-integration-candidate.sql` (private schema, locked control,
dedicated NOLOGIN role, no operational grants), `ks-confirmation-recovery-integration.js`
(fixed authenticated gateway + strict Resend transport), and a native PostgreSQL fixture.
The runtime has no registered route or scheduler and remains locked by default.
Recovery acceptance is recorded atomically with the existing outbox receipt without changing
its original first-attempt timestamp; the separate recovery audit preserves the new claim.

Run from repository root after installing the pinned native-validation dependencies:
```sh
cd payment-release/native-validation
npm ci --no-audit --no-fund
node confirmation-recovery-native.mjs
```

Result: 12 native PostgreSQL 15.14 checks, 23 recovery fixture checks, 10 original sender
regression checks passed. Native test uses synthetic upstream table rows and bounded stubs
for the existing payment-status, streaming-login and receipt functions; mail transport is
injected and never reaches Resend. Native reset operations act solely on the disposable
fixture. This is not evidence of real inbox delivery or a production XUI line.

Before production use: separately approve the locked migration and native rehearsal against
the complete upstream schema; audit the dedicated role for inherited PUBLIC/table/function
access and explicitly authorize only the fixed private gateway functions; configure a
dedicated TLS database connection and trusted operator session; expose a reviewed internal
operator invocation path only. Keep paid checkout disabled. Review Resend's invoice and
the original order's provider history, then authorize a single recipient-bound send. No
live send or deployment is authorized by this candidate.

### Release-native validation

The release-native suite replaces the bounded upstream function stubs with the four
read-only captured production function definitions and actual outbox guard trigger.
The data remains entirely synthetic in a disposable PostgreSQL instance.

```sh
cd payment-release/native-validation
node confirmation-recovery-release-native.mjs
```

Result: 13 additional checks passed (58 total across all four suites), including
concurrent claim exclusion, immutable original outbox history, actual verified payment
and streaming-line predicates, revoked authorization, and uncertain transport handling.
Production catalog inspection found no PUBLIC table grants in public/auth; the four
PUBLIC-executable auth helpers are in a schema without PUBLIC USAGE. The dedicated
worker has not been installed in production, so effective role permissions must still
be checked after a separately approved locked installation. This suite does not
register a production route, send email, or establish live provider/playback evidence.
