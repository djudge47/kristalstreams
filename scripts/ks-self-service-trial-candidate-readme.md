# Self-service trial restoration — fixture candidate

Baseline: published website commit `092ba68bddcfe8779da46e809b3ca0e7497c7977`.

The goal is to restore the existing website signup as a fully self-service **36-hour, one-connection, zero-credit** trial. A customer should verify their email, sign in, start once, and find device setup and streaming credentials in their account without an administrator manually creating or sending a line. The trial starts at the provider's verified expiration boundary, not when the user enters an email.

## Current findings

- Published `/free-trial` currently renders the unavailable state. The previous signup component exists, but its `/api/start-demo` handler is not a published API. The old `ks_request_trial` function is not installed and the old SQL would set the portal active before provisioning a streaming login. Do not restore that handler or SQL unchanged.
- Supabase read-only schema inspection confirmed the prior trial request, notification and operator-attempt tables. Their current counts were zero; this is not evidence that historic accounts never received trials.
- Existing provider trial prototype constrains the Trial package to ID 1, 36 hours, one connection and zero credits. The new fixture validates those values again at dispatch, checks actual provider ownership, package, flags, connections, included groups, password verification, expiration and unchanged credits before completion. Exact production package and provider readback must be rechecked prior to deployment.
- Current production paid queue uses `ks_live_reseller_dispatches`, keyed by reseller; its attempt foreign key and positive-credit constraint reference paid provisioning exclusively. Do **not** insert fake paid receipts, create a synthetic paid attempt, or use a separate independent trial lock that could race paid dispatch. A shared cross-workflow database guard must be designed and validated before enabling any trial creation. Paid checkout is unchanged.

## Run tests

```sh
node --test scripts/test-ks-self-service-trial-candidate.mjs
```

`payment-release/_server/ks-self-service-trial-candidate.js` is an orchestration candidate, not a live API. It requires explicit preview fixture mode and distinct encryption and dedup keys. Its dependencies are supplied by the test, not by a live runtime. It does not send email, contact Roomba, create accounts, register a route, change a database, or modify flags. Tests cover the fixture store's contract, not actual Postgres transactional enforcement, Supabase auth/email delivery, or provider acceptance. The test code uses test-only credentials and synthetic provider data.

## Required before production activation

1. Build and verify a durable trial ledger and cross-workflow reseller guard in an isolated database/test schema. The guard must serialize trial and paid create/renewal dispatches and fail closed after ambiguous responses. Reserve immutable attempt/owner + normalized email HMAC with uniqueness, even after auth account deletion, and an administrator-configured daily cap. Never store the plaintext website or streaming password; bind encrypted streaming credentials to immutable attempt and owner, with a separately managed key and owner-only retrieval. Define explicit retention and account deletion/dispute procedures.
2. Transactionally enforce eligibility against CRM, portal links, legacy trial state, actual verified auth email, paid entitlements and in-flight paid requests. Recheck eligibility at finalization; existing trial/paid users must not receive a second trial. Confirm canonicalization and additional anti-abuse controls (verified email aliases, disposable addresses, CAPTCHA/rate limits) before anonymous public signup. All dispatch checks must be server-side, never based on client metadata. Protect direct RPC access and use least-privilege worker grants.
3. Verify the real provider package/read contract through the existing whitelisted Fixie connection. Implement a strictly scoped trial-only provider adapter; reverify expected username and password, line ID, reseller, package, one connection, correct channel groups, 36-hour expiration and no credit change. Do not retry a create request after an uncertain result. A verified-but-uncommitted line can only retry local completion after reading that exact line; an ambiguous line requires operator reconciliation.
4. In one DB transaction, bind verified line to CRM, the authenticated customer's portal link and trial receipt, publish independently encrypted owner-scoped credentials to the dashboard, activate the profile only if the provider line is verified and eligible, and create an idempotent confirmation-email outbox event. Email should direct the customer to the account dashboard, never include passwords. Define expiry behavior and no second trial. Confirm paid conversion rules independently; existing production paid worker is not changed by this candidate.
5. Restore the existing trial form and device-guide path only after integrating the server contract and testing it with an isolated preview database and fixture provider. Check confirmed-email redirect, signup/sign-in, retry/reload, account dashboard, expiration, and responsive layout. Ensure API is protected, not cached, and uses a separate fail-closed production control.
6. With explicit approval of one limited live test, verify actual line creation, owner-only credentials, device login and CRM state, email delivery and zero credit usage. Reconcile any uncertain provider result before proceeding. Only then review production rollout and rollback, keeping the published APK, paid checkout and current customers intact.

This branch does not activate the live trial button. Production remains on the approved website release.

## Phase 2 — isolated native PostgreSQL integration (December 16, 2026)

The database integration candidate is in `db-fixture/`. The three SQL scripts explicitly refuse any database except `ks_trial_fixture`; none is a Supabase migration. The PostgreSQL 15.14 rehearsal uses only fabricated accounts, a loopback-bound disposable database, and a simulated provider. No production DB changes, live emails, provider accounts, or paid credits were made. The local fixture adapter also refuses production mode, non-fixture database identity, or a role other than the fixture service role.

The live metadata inspection identified an **existing** common reseller exclusion trigger on seven reservation tables (live paid provisioning, preview provisioning, setup review, CRM renewal, CRM live renewal, CRM order renewal, paid renewal send). `ks-trial-shared-reseller-guard.sql` rehearses adding the trial slot to the same advisory transaction lock and all seven checks, retaining a durable slot across provider timeouts. The candidate also rehearses an owner-level checkout fence because the live checkout reservation RPCs lock the request after insertion rather than locking the profile first. It fences new/bound checkout requests while a same-owner trial's provider outcome is unresolved; it does not suppress actual settled-payment receipt recording. A late paid receipt blocks trial completion for review. The legacy admin-only Preview trial prototype and all other operator/provider-write routes must still be individually verified against the common guard before enabling production trials.

The durable fixture transaction persists an immutable owner/email dedup identity, encrypted login, username hash, provider expiry, and zero-credit trial evidence. Only after provider verification and final eligibility checks does one transaction insert CRM customer, owner portal link, legacy trial receipt, activity, profile activation, and one password-free email outbox row; it then releases the shared reservation. A separate fixture credential reader confirms server-verified auth identity, CRM/portal/profile/receipt binding, trial expiration, and decrypts only the matching owner's login. It is **not** an exposed endpoint. The outbox is not an email sender. The ledger's unique HMAC identity persists across auth deletion in ambiguous cases. The production design still needs retention policy, anti-abuse rules, stronger dedicated gateway grants, and reconciliation/expiry handling, including verified trial-to-paid conversion.

### Verified tests

- 44/44 orchestration simulation tests after introducing authenticated email confirmation binding, username hash, and credential-reader support.
- 25/25 native PostgreSQL checks, including transactional rollback on a forced outbox constraint error, safe verified-line completion retry, all seven reseller reservation paths in both directions, pending payment/checkout exclusion, same-owner checkout race, concurrent signups, daily cap, duplicate email after auth identity removal, owner-only credential read and denied public grants. The paid checkout fence allows other users' checkout and requests following successful trial completion; the paid conversion itself is **not** validated.
- Native test fixtures reproduce relevant table fields, constraints and the common reservation trigger, not the entire production schema, existing production triggers, production roles, actual provider, SMTP, or hosted runtime. SQL fixture schema must be reconciled with all current database permissions, constraints, triggers, and existing paid/renewal regression suites in an isolated Supabase environment before a production migration is considered.

Rerun from a repository with `pg` installed and local PostgreSQL binaries available:

```sh
node --test scripts/test-ks-self-service-trial-candidate.mjs
KS_TRIAL_PG_BIN=/path/to/postgres/bin bash scripts/run-ks-self-service-trial-native.sh
```

The native runner creates a fresh, password-protected loopback PostgreSQL instance, runs tests, then shuts down and removes only its own temporary cluster. No hosted dev database or commercial account is required. Next development step: implement the scoped provider/auth/runtime adapters, fully verify production-compatible database grants and all provider-write gates, wire the original trial form and dashboard in a protected preview, then test live activation only after explicit approval of one limited trial.

## Phase 3 — protected hosted preview candidate

The original `/free-trial` entry now shows `TrialConnectedPreview` only when the build is a Vercel **preview** of this exact development branch. Production continues to render `TrialAvailability`. The two new API endpoints are similarly branch- and preview-gated before examining request data. The existing paid/CRM allowlist remains exact, with only these two explicit guarded preview routes added in the development branch.

- `POST /api/ks-trial-preview`: accepts only a fixed synthetic scenario. Rehearses server-side signup verification, Trial form encoding, normalized provider response parsing/password verification, encrypted credential handling, CRM/outbox simulation, idempotent confirmation request format and owner-only sample credentials. The provider and email mock transports use reserved `.invalid` domains and injected requests. No customer inputs, hosted writes, live accounts or email are sent. The display clearly marks sample credentials as unusable in any device.
- `GET /api/ks-trial-preview-readiness`: read-only check of existing preview XUI/Fixie settings and the actual provider account/catalog response. Requires the protected preview on the exact development branch. Uses only existing `user_info` and `packages` read handlers; returns fixed status booleans, never provider credentials, account identifiers or balances. Checks trial package 1, 36 hours, one connection, zero credits, valid channel groups. Does not create a line, query customer lines or send email. It does not prove production reseller identity, actual trial creation acceptance or email delivery.
- Preview signup, sample email verification, activation and sample dashboard offer a full rehearsal, with optional interrupted-provider/duplicate/completion/email-pending scenarios. Real email key remains production-only; no secrets are copied. A live sender, real Supabase session/account creation, durable production schema/gateway, provider write adapter, trial conversion, and public activation still require controlled integration and verification.

Tests: 19/19 preview tests, 44/44 orchestration tests, 25/25 previously verified native PostgreSQL tests. Build admission adds both fixture suites, and the exact API allowlist regression test checks that the new routes cannot be accessed with suffixes. Hosted preview verification is separate from local tests.

### Locked production foundation — 2026-12-16
- Production Supabase migration `ks_trial_locked_foundation` applied successfully. Source: `scripts/ks-trial-production-foundation.sql`. Do not reapply to the same database.
- Four new RLS-enabled tables (including one ungranted public reservation table); execution role cannot log in or read/write them. Worker gateway exposes only locked readiness. No public/client/service role access. Both activation and email are constrained off; no pilot owner, guard revision or reseller assigned.
- Native disposable PostgreSQL validation: 35/35. Read-only production postcheck: four RLS tables, zero unexpected grants, zero trial attempts/outbox/reservations; original public trigger and shared guard fingerprints unchanged.
- Trial email transport candidate: 14/14 isolated tests using injected mocked requests. Not imported into a hosted route or enabled; no real email has been sent. Resend API acceptance is not inbox delivery evidence.
- Next: independently gated transactional worker/gateway, shared guard and authenticated session checks, controlled pilot using a new verified owner, actual zero-credit 36-hour provider activation, verified CRM record and real inbox confirmation. Do not enable public trial until all pass. Preserve paid checkout and customer records.
