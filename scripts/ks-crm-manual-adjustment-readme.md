# Manual CRM adjustment candidate

Based on production commit 9f106b985ef9f1b99025afb40453753613472a49.
The existing Edit modal retains ordinary contact/device/notes updates. Manual CRM adjustment opens a separate review with package label, connection limit, expiration, service status, monthly rate, and billing renewal date. No payment entry, service provisioning, password, line ID, trial classification, or provider operation exists in this endpoint.

The review shows old/new values and UTC timestamps. The authenticated admin is verified server-side using the same confirmed identity as the existing CRM. The service-role-only RPC locks the identified row, checks all six original values, rejects protected preview rows and trial/personal plan/billing changes, and records the administrator ID, reason and before/after fields in customer history atomically. Normal authenticated column grants are unchanged. The runtime gate defaults off; candidate previews cannot write.

## Verification and release
1. Run node scripts/test-ks-crm-manual-adjustment.mjs, then the repository's typecheck, lint, existing CRM read-route and permission tests, and complete build.
2. Apply the candidate SQL to an isolated disposable fixture database only; verify rollback on wrong/stale identity, protected test, invalid status, trial billing attempts, non-admin role, history insert failure, and no changes to credentials, other customers, payment rows, provider or renewal execution.
3. Review the UI with fixture records; verify date/time and mobile layout. No production admin login or production XUI is required for the fixture.
4. Only with separate release approval install the migration in production, verify exact RPC privilege boundaries and existing customer/payment counts, and enable the gated server and frontend build together. Verify rollback can disable the runtime flag immediately without changing customer data.
5. Before first real adjustment verify the provider status and chosen date. The UI does not automatically import verified XUI values; that may be added in a separately reviewed change. Monthly CRM rate represents the stored monthly amount, not total term price.
