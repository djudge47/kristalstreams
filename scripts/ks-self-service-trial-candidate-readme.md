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
