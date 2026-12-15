# Kristal Streams — public new-service release review

Owner policy (December 15, 2026): genuine verified paid new-service orders only; all 20 plans at exact reviewed provider credit cost; maximum 47 credits per UTC day (47,000,000 microcredits), at most three orders/day, at least two whole credits remaining. No test payments, test credit expenditure, proxy changes, renewals or existing-customer modifications.

**Status: isolated native verification passed; live cutover not authorized or performed.** Existing production release a4fb85c01d4aa931888ca1b9c28b837f7fd2a3f1 remains untouched. New public UI requires its own production build flag; it remains disabled in the live deployment.

## Candidate implementation

- Admission: private package approvals must match the retained credit/price catalog and fresh read-only provider quote. Capacity is held atomically before Stripe Checkout, under a per-reseller policy row lock. Existing customer/receipt/CRM/trial exclusions preserved. Exact retry retains one hold. Unknown or abandoned session state retains its hold unless a server-side Stripe read proves an exact, expired, unpaid, bound session with no PaymentIntent and no recovery link. Release evidence is append-only; the original hold remains for audit.
- Budget: include unresolved older automatic dispatches and outstanding checkout holds. When a held order becomes one immutable dispatch ledger entry, count it once. Cap is exact, reserve conservative. Provider balance is rechecked before dispatch.
- Worker: public claim, policy, reservation and dispatch gates bind the exact paid receipt to the private held package and approved revision; old Bronze designated policy remains separate. Confirmation uses the exact receipt only after verified completion. Scope switch cannot silently fall back to pilot.
- Checkout: server read-only provider quote only after confirmed identity and order validation; no browser-supplied provider quote accepted. Both public policy and checkout switches and exact daily units must be present.
- Locked installation: three candidate SQL files (admission, worker gateway, locked privileges). The assembler emits them as one transaction. The grant candidate preflights locked controls, no unresolved work, restricted worker identity, and rejects unexpected permissions. Only dedicated service-role functions and private worker gateway calls are granted; no public enable, direct worker table grant or provider write.
- Recovery: bounded server-side sweep during confirmed checkout, terminal Stripe proof, private SQL rechecks and append-only release, old reference excluded from dispatch. Ambiguous states stay held for manual review. No scheduled sweep; a subsequent confirmed checkout triggers recovery.
- Public checkout, payment return and credential view staged behind VITE_KS_PUBLIC_CATALOG_UI=1. Public mode is mutually exclusive with pilot/review mode. It requires automatic production mode and exact public policy flags.

## Verified December 15, 2026

- Live read-only inspection: Supabase PostgreSQL 15.14; both automatic and live checkout controls disabled; prior designated policy disabled; no unresolved dispatch or pending live queue; public hold/release schema not installed. Stored verified catalog matches 20/20 reviewed price and credit entries; no active per-package approvals under the old policy. One verified sponsor. No private customer rows or credentials retrieved.
- Native role inspection: existing worker is NOINHERIT, NOBYPASSRLS, not a superuser; private gateway access and new claim execution not granted. Relevant service role permissions inspected; verified login-reference/reveal calls still require the new narrowly scoped service-only grants.
- Stripe read-only: current live webhook enabled for checkout completion and asynchronous payment success/failure; retired endpoint disabled. No Stripe charges created.
- Vercel: protected staging build READY; existing production remains unchanged. Necessary existing runtime environment variable names present; new public controls not configured. Presence of names does not establish working secret values.
- Native PostgreSQL 15.14: 42 admission/capacity groups plus 11 independent native role/concurrency/worker claim groups passed. Concurrent customers cannot exceed three orders/day, the 47-credit cap or two-credit reserve. Duplicate claims, alternate IDs, locked controls, wrong amounts, existing customers/trials and stale bindings checked.
- Twenty complete isolated purchase workflows passed using actual checkout/webhook/worker application source with native local DB/TLS and exact restricted grants. Includes largest 47-credit plan, verified payment fixture signature, durable receipt, one simulated provider creation, CRM/billing, encrypted credentials, owner-only retrieval, one simulated notification, duplicate suppression, refund and relock.
- These are controlled fixtures, not actual purchases. No production database, payment, provider or mail writes, no credits used. See native-validation/README.md for reproduction.

## Remaining live cutover gates

1. Obtain explicit deployment authorization and verify a recoverable backup and rollback. Confirm live controls locked and no newly unresolved work, install the atomic locked candidate, and verify actual target ACLs, RLS, constraints and gateway identities after installation; stop on discrepancy.
2. Obtain fresh read-only live provider identity, exact catalog fingerprints and balance via the configured static-IP route; saved catalog is not a fresh quote. Configure the sponsor-bound per-package approvals, exact caps, two-credit reserve, finite policy expiry and emergency admission/dispatch locks with no new payment or credit spend.
3. Verify the authenticated production-capable worker, customer browser sign-in/checkout-display/payment-return/credential-view paths through a protected deployment without creating test charges or provider accounts. No real live browser workflow or genuine payment has yet been verified by this rehearsal. Never route real traffic to a partially configured release.
4. Promote only the verified artifact and explicitly enable public sales when all guards pass; keep reconciliation and rollback available for uncertain payment/provider/notification results. Do not rotate credentials or touch existing customer lines. The first genuine paid new-service order is the first real end-to-end transaction; monitor it rather than creating a paid test.

The production site remains on the earlier locked release; this review does not confer authorization to enable live checkout or spend credits.

### Cutover preflight update — December 15

Verified that all five pre-install live gateway definition hashes match the retained source-only baseline files and all existing private gateway schema, table and function ACLs are owner-only. Native locked-only rollback restored exact baseline functions, ACLs and policy/approval rows; it refuses active controls. This is a scoped schema rollback, not a full database backup.

The production readiness build initially failed because the automatic worker LOGIN validity had expired December 13. The existing credential's validity was extended temporarily (two hours), without a password rotation or new database grants. The subsequent production-configuration build verified the worker's TLS/role/locked gateway access and a fresh provider identity and all 20 catalog mapping fingerprints/costs/prices. Only seven plans fit the currently available balance after the two-credit reserve. No provider mutation, test payment or test credits. Production customer traffic remained on the previous deployment at inspection. Preflight build only: validation branch, not a public activation artifact.

Full database backup availability remains unverified: the dashboard requires a signed-in Supabase session. Never activate public sales before the backup and remaining live checks are accepted. Align the worker validity with the explicitly bounded activation policy so an expired worker cannot silently strand a paid order.

### Locked installation checkpoint — December 15

- Production database locked schema migration applied successfully. Post-install check: both new tables have RLS; five dedicated worker functions, six service-role functions, zero browser execution grants, no private worker direct table access. New holds, releases, package approvals and unresolved work all zero; automatic, dispatch and legacy checkout controls remain disabled.
- Automatic configuration saved for a production-capable staged build; custom production domain auto-assignment remains disabled. Existing production deployment was unchanged at verification.
- Stage build commit 00b110228bede66436a87f7b9f78bab0dc7dbf8b checks actual worker TLS, exact restricted role permissions and fresh live catalog identity/cost proof. The currently affordable subset is seven plans with the reserve preserved.
- Reviewed activation SQL and emergency locks are source-only; native test verified exact 20 approvals, 47-credit UTC daily cap, 3-order maximum, two-credit reserve, finite 30-day validity and one-day worker credential buffer, catalog mismatch rejection, and both emergency lock behaviors. Legacy/manual checkout/dispatch stays disabled. Activation has not been executed.
- Full database backup verification and authenticated staged customer workflow remain outstanding. Do not promote or activate until these are established. No new payment or provider mutation.
