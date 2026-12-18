# Paid credential choice — isolated foundation

This candidate is based on the approved restoration commit `d001d865133cf5f98d576a882541c88d51de8ef4`. It adds a pure server-side validation and encryption primitive and fixture tests only. No checkout route, database migration, worker call, provider write, existing login or deployment setting has changed.

## Proposed customer flow

New service checkout offers **Choose my own streaming login** or **Generate a secure login for me**, using the existing trial form as the starting point. Website credentials remain separate. Custom policy reuses the current conservative trial rules (8–32 character case-sensitive username; 12–64 alphanumeric password containing letters and digits; reserved generated-account prefixes denied). Do not claim that a username is available until a supported provider check has confirmed it.

Server-side checkout must first verify the website user, canonical order and new-service-only request. Reserve the encrypted choice in a private, minimally privileged storage transaction bound to that owner, request ID and canonical server-computed order digest. Never put the plaintext credential or its password hash in Stripe metadata, payment receipts, application logs, URLs, analytics, or browser persistence. A same-request retry must reuse the identical saved choice or fail closed; never replace the secret for a checkout already associated with payment. No new provider line should be created before payment verification.

## Required before activation

1. Inspect the actual production reservation/worker RPC contracts, implement a separate restricted reservation store with retention and safe cleanup, and test retries, concurrent submissions, cross-owner requests, cancelled/expired checkouts and delayed payment fulfillment using local fixtures. Confirm the exact payment/session is bound to the reservation before opening the choice.
2. Add supported, read-only XUI availability checks and handle ambiguous responses/username races safely. Do not spend credits or retry a create operation after an uncertain provider response. Confirm the provider can create and verify custom paid logins; the current paid provider read path expects generated-length credentials.
3. Implement a versioned provisioning envelope and verification path for custom paid credentials without changing the existing `ks-live-login-envelope.js` contract for current accounts. Use the saved choice for a custom login, or generate exactly once for generated mode. Do not permit takeover of pre-existing XUI usernames. Ensure the CRM and customer dashboard reveal only the verified account to the appropriate authorized user.
4. Add the form to the new-service order review only. Test end-to-end with fixtures and verify that renewal, trial, current CRM records, existing credentials and the original login recovery path remain untouched. Keep production gates locked until the entire flow is proven and explicitly scheduled for release.

Run `node --test payment-release/scripts/test-ks-paid-credential-reservation.mjs` to validate the isolated primitive and legacy compatibility with synthetic test data. These tests do not prove provider support, payment integration, secure storage, or live activation.
