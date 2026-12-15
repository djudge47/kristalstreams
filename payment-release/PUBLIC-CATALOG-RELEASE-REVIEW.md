# Kristal Streams — public new-service release review

Owner approval (December 15, 2026): genuine verified paid new-service orders only, all 20 listed plans at their exact reviewed provider credit cost, maximum 47 credits per UTC day (47,000,000 microcredits), at most three orders/day, at least two whole credits remaining. No test payments, test credit expenditure, proxy changes, renewals, or existing-customer modifications.

This draft is **not approved for installation, promotion or public activation**. Existing production release a4fb85c01d4aa931888ca1b9c28b837f7fd2a3f1 remains untouched. All new RPCs and worker grants are locked by default. The new public UI requires its own exact production build flag; it remains disabled in the live deployment.

## Candidate implementation

- Admission: private package approvals must match the full retained credit/price catalog and fresh read-only provider quote. Capacity is held atomically before creating Stripe Checkout, under a per-reseller policy row lock. Existing customer/receipt/CRM/trial exclusions preserved. Exact retry retains one hold. Unknown or abandoned session state retains its hold unless a server-side Stripe read proves an exact, expired, unpaid, bound session with no PaymentIntent and no recovery link. Release evidence is append-only; the original hold remains for audit.
- Budget: include unresolved older automatic dispatches and outstanding checkout holds. When a held order becomes one immutable dispatch ledger entry, count it once. Cap is exact, reserve conservative. Provider/external reseller balance is rechecked before dispatch.
- Worker: public claim, policy, reservation and dispatch gates bind the exact paid receipt to the private held package and approved revision; old Bronze designated policy remains separate. Confirmation uses the exact receipt only after verified completion. Scope switch cannot silently fall back to pilot.
- Checkout server: server read-only provider quote only after confirmed identity and order validation; restricted new service; no browser-supplied provider quote accepted. Both public policy and checkout switches and exact daily units must be present. No new API endpoint.
- SQL candidates are separate, not auto-applied: first `ks-public-catalog-admission-candidate.sql`, then `ks-public-catalog-worker-gateway-candidate.sql`; locked empty-live-work preflight; no worker or checkout grants. Existing complete receipt/queue, CRM, billing and encrypted-login functions are reused.
- Policy/checkout JS offline checks run against real source; PGlite fixture uses wholly synthetic rows. Native PostgreSQL role/concurrency and end-to-end public checkout test remain necessary.

## Deliberately remaining before release

1. Validate both SQL files on isolated PostgreSQL with the actual baseline schema, native worker/authenticator identity, ACL and RLS checks, parallel admissions and dispatches, policy expiration/race cases, completion/notification across all tiers. A PGlite smoke fixture does not establish native session-role or concurrency behavior.
2. Recovery candidate added: bounded server-side sweep during confirmed checkout, exactly matched terminal Stripe proof, private SQL rechecks and append-only release, old reference permanently excluded from dispatch, explicit customer retry with no automatic second payment. Cases with any PaymentIntent, unbound session, recovery link or ambiguous evidence remain held for manual review. Verify native transaction behavior, service-only grants, Stripe object/API compatibility, and failure/timeout handling before enabling. No scheduled catch-up added; recovery occurs on a subsequent confirmed checkout.
3. Public buy, payment return and credential view are now staged behind VITE_KS_PUBLIC_CATALOG_UI=1 (mutually exclusive with pilot/review UI; requires automatic production mode plus exact public policy flags). Keep all live flags disabled until public DB and worker readiness verified. Validate real authenticated caller paths and browser workflows without any actual customer charge.
4. Fresh read-only live catalog, balance, approved per-package fingerprint and exact cap verification; configure the sponsor-bound public policy and finite expiry, authenticated recovery trigger and emergency admission/dispatch locks. No stale snapshot should authorize a package.
5. Install only after a reviewed backup/rollback and explicit deployment approval; grant only dedicated RPC and gateway privileges. Never enable public purchase until the full release is verified, including how to reconcile payment success and uncertain fulfillment. No real test order or reseller expenditure requested.

Regression checks must use synthetic data. Do not change provider credentials or existing live customer lines.
