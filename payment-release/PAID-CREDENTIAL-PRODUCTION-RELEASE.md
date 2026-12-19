# Paid credentials production release preparation

**Status: candidate only. No live deployment, migration, policy adjustment,
customer update, payment or XUI activation authorized by this document.**
Candidate native/UI checks: run 50401808117 (166 cases and transaction groups;
web-only bundle compiled; TypeScript comparison introduced no new diagnostics).
The currently deployed website is retained until the entire release is verified.

## Read-only production checkpoint — 2026-12-18

- Production Vercel deployment `dpl_2g9vgi5mNb1GkwLYnbmQ83VoLKXK`: READY.
- PostgreSQL 15.14, existing automatic worker, shared ledger, verified reader and
  attempt guard present; new private paid-choice schema absent.
- CRM rows 20; one completed v1 paid provisioning attempt, zero unfinished
  attempts, active dispatch locks, pending live orders, orphan claims, unbound
  checkout requests or bound checkout requests without receipts.
- Automatic control and one approval policy were active; manual operator off.
  This means installation must NOT proceed merely because the queue was empty.
- Existing attempt guard definition SHA-256:
  `b5e8e74fd4c8ce337981c9c40259296ca73005dfabb1dc0cfbe5433161caf634`.
  Reverify at the cutover; never silently adapt an unexpected definition.
- Production connector is postgres, can create roles, has BYPASSRLS, but is
  **not superuser**. The fixture-only NOLOGIN BYPASSRLS reader role creation
  cannot be assumed to work in production. Review a least-privileged
  production-compatible owner/grants design; separately verify it under the
  same role capabilities before approving the migration.
- Existing checkout/credential functions service-role-only; automatic gateway
  worker-only; browser authenticated role denied on these inspected RPCs.
- GitHub stores approved APK via a 134-byte Git LFS pointer; OID equals
  `bf361aee36acb870bcbbc255a75cc241333c794ac0a14845b0e04187a962287a8` and
  size is 160058490. Ordinary source checkout without LFS cannot verify the
  real installer. The manual-review distribution CI checks LFS hydration and
  retains the original full-build installer hash guard, without publication.
  No APK bytes or distribution configuration have been modified.

Repeat the aggregate-only `sql/ks-paid-choice-release-preflight-read-only.sql`
before planning a cutover. Counts are a point-in-time observation, not evidence
that future orders will not arrive.

## Required release sequence

1. Verify the approved APK full distribution build; compare the latest test
   commit and exact repository artifact. No replacing the APK with a dummy.
2. Package a production-specific locked migration and rollback with a reviewed
   guard hash, least-privileged role grants, empty new tables, and an explicit
   admission/worker lock prerequisite. Never apply the disposable SQL files to
   live Supabase. Test real PostgreSQL role capabilities against a synthetic
   completed v1 record; ensure original tables, functions and history remain
   compatible. Keep the new checkout functions inaccessible until reviewed.
3. Implement production-only runtime composition with separate explicitly
   locked checkout API, mixed scheduler and owner-only credential reveal.
   Keep checkout and activation gates separate. No trial or renewal policy
   changes, no credential data in Stripe metadata or log output. Do not
   silently fall back to random credentials or select version from the browser.
4. Verify provider read-only connectivity from the approved static egress
   using the actual provider package mapping and approved USA Channels,
   Movies English and Series English IDs; do not change existing bouquets.
   If Roomba is unavailable, retain current production. Provider has confirmed
   it does not offer a username availability check; real duplicate responses
   and possible credit impact are unresolved. No paid create test without
   explicit approval of the cost and reconciliation plan.
5. Before any install, establish an approved maintenance window. Prevent new
   admissions, wait for existing paid/unpaid/ambiguous checkout holds and
   worker claims to be settled or safely reconciled; stop automatic dispatch
   only with explicit approval. Re-run preflight, verify backup/restore and
   prepare deployment rollback. Do not consume a real credit or charge a
   customer as a test.
6. Install the reviewed locked schema without activating new checkout.
   Verify legacy dashboards and login readers, role grants, and unchanged CRM
   row counts. Release the compatible scheduler/reader before allowing v2
   checkouts. Enable the customer choice UI/API last, only after live provider
   gate and approved canary criteria. Never roll back to a v1-only runtime
   after accepting v2 orders; disable NEW admissions first and preserve
   immutable history until all v2 orders are safely completed or reconciled.

## Known remaining blockers

The current implementation is explicitly fixture-only; no production v2
credential route or live provider adapter is registered. Existing TypeScript
diagnostics remain in older application files, with one declaration corrected
by this candidate and no newly introduced diagnostics. An isolated web
bundle is not proof of an approved full installer distribution build.

## Locked-install rehearsal candidate (2026-12-18)

Approved full website build and the real, exact 160058490-byte APK both passed
GitHub Actions run [50404650424](https://github.com/djudge47/kristalstreams/actions/runs/50404650424).
An additional aggregate-only checkpoint confirmed the public automatic policy
is still enabled, direct checkout control is off, and unresolved holds are zero.
No live control or record was changed.

The deterministic locked-release assembler emits install or pre-activation
rollback SQL only; it never connects to a database. It pins both reviewed
disposable source versions and the exact existing production guard fingerprint.
For review, generate from the checked-out candidate (not from production):

```sh
node payment-release/native-validation/assemble-paid-choice-locked-release.mjs install > locked-install-review.sql
node payment-release/native-validation/assemble-paid-choice-locked-release.mjs rollback > locked-rollback-review.sql
```

The locked stage requires PostgreSQL 15.14, the non-superuser postgres role,
all admission/worker/manual controls disabled, and no unresolved orders; it
takes short transaction locks and fails closed on any mismatch. It creates
only the empty private tables and locked routines: no new role, no changes to
the existing v1 attempt guard or trigger, no new legacy trigger, no grants to
any non-owner role, including unexpected Supabase default ACLs. Postgres
retains ownership, including the existing receipt/worker-identity-checking
definer; this is a locked-only design, not approval to grant its execution.
Review least privilege for the separate activation step. The rollback
requires the original guard and controls, empty sidecars and owner-only
privileges. It drops the exact candidate objects using RESTRICT, never CASCADE.

The separate branch-only native workflow tests actual PostgreSQL 15.14,
the restricted role, a completed synthetic v1 order, hostile fixture default
ACLs, gate refusals, access denials, old reader and worker compatibility,
unchanged hashes of synthetic historical rows, and rollback. No live call.
Do not execute the candidate against production based on this document alone.

## Gated production runtime composition candidate

The locked-install rehearsal passed in
[run 50406622893](https://github.com/djudge47/kristalstreams/actions/runs/50406622893)
under production-like PostgreSQL privileges. Its earlier standalone run stalled
at GitHub checkout; the established suite ran the same test successfully.

The mixed candidate reuses the one existing checkout function with explicit
`X-KS-Paid-Choice: 1` routing. The header is not authorization or fulfillment
version selection. Customer identity, exact price, provider quote and
immutable reservation still authorize checkout. With all new flags absent,
the old production route/worker/reader remain unchanged. With compatibility
enabled, unmarked new checkout is denied; turning off choice admission stops
new admissions, not completion/reveal of already-paid orders. Do not disable
mixed compatibility while any v2 order or login exists.

New environment settings (NOT set in production by this candidate):

- `KS_PAID_CHOICE_ENABLED=true`: compatibility runtime, only after reviewed
  database activation/grants. The worker checks actual private/public grants,
  existing guard version, trigger and restricted identity before claiming.
- `KS_PAID_CHOICE_CHECKOUT_ENABLED=true`: separate admission switch; turn on
  last, alongside the future production UI release.
- `KS_PAID_CHOICE_PROVIDER_VERIFIED=true` and
  `KS_PAID_CHOICE_APPROVED_BOUQUETS`: exact independently verified
  name-to-numeric-ID mapping for USA Channels, Movies English, Series English.
  No production IDs are guessed or supplied by this candidate. Verify the
  provider mapping and keep it stable across admitted/unfinished orders.
  The checkout checks that the approved IDs are present in the live package
  catalog. Only the v2 review and create form narrow bouquets, retaining the
  original package fingerprint, price and credit policy. Legacy orders retain
  their full original package bouquet list.

No new live function deployment, DB activation grant, production flag, real
Stripe create or XUI line creation. Production UI remains rehearsal-only
pending final review. The native suite additionally exercises the actual
production-composition factories against synthetic Stripe, real disposable
PostgreSQL roles/TLS and simulated provider/mail, including rollback-safe
admission controls, owner reveal, duplicate uncertainty and legacy compatibility.

## Separate pre-admission activation and policy pin

The offline assembler now emits a separate activation and deactivation
transaction. The activation requires the previously locked, empty install,
the exact reviewed v1 guard, disabled admission/dispatch, no unresolved orders
and an explicit verified provider name-to-ID mapping. It refuses incomplete
or duplicate IDs and has no default mapping. The policy is pinned in an
owner-controlled private schema comment and in the v2 insertion guard.
The worker and checkout readiness gate compare the entire named mapping
(not just the ID set) with the database pin. The v2 database trigger rejects
any other ordered bouquet list; v1 still takes its original path. Narrow
service/worker grants are added only during activation. The receipt reader
uses the existing postgres-owned SECURITY DEFINER model, with immutable
search path, explicit worker identity and receipt/owner checks; no new
BYPASSRLS role or legacy table grant is created.

The deactivation transaction is only for pre-admission rollback: all
controls must already be off; the original guard fingerprint, active
trigger and reviewed routines must match; both new tables must be empty.
After any new reservation (even unbound) or v2 attempt, do not use this
rollback or disable mixed compatibility. Existing paid orders must be
completed/reconciled using their original version. The emitters do not
execute SQL or turn on checkout. No provider bouquet IDs are established
by saved package exports containing numeric arrays alone.

The production candidate remains locked pending authoritative named
provider IDs, review of the release grants/maintenance preflight, and
production UI release review. Native production-composition fixtures use
explicitly synthetic IDs and never touch live accounts, payments or XUI.


## Named provider mapping verified (2026-12-18 America/New_York)

The reseller operator supplied the actual XUI v1.5.5 bouquet table rows
using read-only browser inspection. Each label was paired with the same
row's `input[name="bouquets_selected[]"]` numeric value:

- USA Channels: 1
- Movies English: 60
- Series English: 63

No edit, purchase or save was needed to inspect those rows. All 53 entries
in the user's December 9 2026 read-only Roomba package export (checked
16:08:37 UTC) contain all three numeric IDs, including the 20 standard
paid monthly/quarterly/semiannual/annual connection packages and the
five 24-month packages. This is historical catalog corroboration, not a
fresh live API snapshot. The mapping is now recorded in
`config/ks-paid-choice-approved-bouquets.json` and the offline production
activation/deactivation compiler refuses a different mapping. Isolated
tests continue to use synthetic IDs independently of the production pin.

The activation compiler still emits SQL only, never executes it, and
requires the mapping file explicitly. A fresh authenticated provider
package read and the normal prerelease database/role checks remain
mandatory before enabling new paid-choice admissions. No production
environment variable, database privilege or existing customer record was
changed. The existing legacy checkout and customer login remain untouched.


## Optional adult bouquet — verified, not active

The reseller operator read the XUI row named Adults; the corresponding
`bouquets_selected[]` value is 13. The checkbox was unchecked in the inspected
row. The December 9 read-only package export includes ID 13 in all 20
standard paid packages and five 24-month packages, but not in the 20 paid
packages explicitly marked Without Adults. This does not replace a fresh
provider package check. The operator approved an opt-in option for eligible
adult customers only; the original three defaults remain unchanged.

The separate optional-bouquet policy file is a design/evidence record, not
an active checkout switch. The existing v2 activation pin must continue to
allow only IDs [1,60,63]. Do not add 13 to that pin or silently change the
existing reservation envelope. An independently reviewed future extension
must record the customer's explicit opt-in and server-verified age
eligibility before any request to assign 13; bind these to the checkout,
validate against the current package and reject ineligible access or policy
drift. Do not treat a checkbox alone as verified age. No verification provider
or workflow is selected yet. No existing subscription or customer record may
be changed by this feature. No production flag, database grant, XUI line or
payment is changed by this record.

## Production checkout interface candidate

The normal Vercel production build now derives the public credential-choice
interface flags only after all existing production phase checks, the exact
inspected default programming policy, the actual restricted-worker
read-only activation check, and the fresh authenticated provider package
snapshot (all 20 currently supported public paid plans). An external VITE
marker cannot authorize this build: the wrapper explicitly resets the
derived flags, including overriding stale dotenv values, and turns them on
only after both proofs. The actual checkout handler separately rechecks
authentication, package availability, database policy and admission before
any Stripe session. The standard interface displays the three included
bouquet names; it does not advertise or request Adults ID 13.

The mixed compatibility switch and new-admission switch remain distinct.
With mixed enabled and new admission disabled, the production build keeps
payment status and credential reveal available and hides the new purchase
route. With mixed disabled and no choice-admission request, the prior
website checkout remains unchanged by default. The wrapper runs the new
offline build-gate, browser request, and named-policy tests using the
existing sanitized test environment. The branch workflow compiles both
rehearsal and production-mode web bundles in memory, not distribution APKs.

This is not a deployment, a production preflight result, a database
activation, or a provider call. A maintenance cutover still requires a
fresh actual provider read, a reviewed paused-admission database install
and activation, and explicit authorization. No current customer changes,
charges or credit consumption are included in this candidate.

## Fresh live CRM connection and status permission finding — Dec 18, 2026

At 8:26 PM EST the authenticated live CRM owner-account status check returned
provider-enabled service, three allowed connections, and an expiry in April
2027. The check used the existing read-only route; no data, balance or payment
changed. This proves a fresh account/line read, not the complete current
package-to-bouquet catalog or playback. The fresh authenticated package mapping
gate is still required before paid-choice release.

The completed paid record's status check instead returned HTTP 409 before any
provider request. A boolean-only production database inspection confirmed its
unique payment, attempt, CRM and portal references all match, and that the
service role has deliberately **no** SELECT access on the protected billing
bindings and provisioning attempts tables. Do not broaden these grants.
The candidate now recognizes only SQLSTATE 42501 (privilege denial) and uses
the existing strict live reseller/account, exact line ID and exact saved
username check for status only. All other ledger failures remain blocked;
a changed username cannot be accepted by this fallback. Tests cover those
refusals, the verified immutable paid binding path and the unchanged legacy
path. No production deployment or database modification is made here.
