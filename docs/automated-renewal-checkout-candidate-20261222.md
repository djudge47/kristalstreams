# Automated renewal checkout candidate — 2026-12-22

Based on deployed website commit 8a0a86e205e785cb673bb7aa0809715ffc3902e2.
This branch is not a release: no public route, UI activation, payment flag,
provider mutation, database migration or production deployment is included.

The private checkout candidate builds on the existing v2 service binding.
It checks confirmed Auth identity, an approved linked account, exact saved
retail terms, same package, matching CRM/provider expiry, enabled paid status,
channel selection, fresh catalog and available credits. It rejects custom
rates, expired accounts, plan changes and unverified links. It requires an
explicit renewal flag and a trusted completion-readiness policy; no default
readiness policy exists. The reserve response must bind the external line
verified by the candidate before Stripe creation. Existing checkout callers
are unchanged.

The paid review, send ledger and completion adapters are pinned to the restored
Supabase project on this isolated branch. The existing completion adapter is
still restricted to its controlled reset policy; this does not establish
general renewal execution semantics. Historic Preview payment history fixtures
retain the original project identity.

Remaining implementation before any live activation:
- Integrate the owner-scoped resolver, trusted provider reader and durable,
  fail-closed worker-readiness gate into the existing production checkout path.
- Confirm supported provider extension semantics, then implement the paid
  same-package execution worker, atomic claim, ambiguity reconciliation,
  post-write readback and CRM/receipt finalization.
- Integrate customer service selection and renewal status with the website.
- Run the full repository CI and native database integration tests on the
  candidate; no live payments or XUI mutations are needed for these tests.

Focused validation: node --test payment-release/scripts/test-ks-renewal-checkout-candidate.mjs
(17 passing; intercepted fictional Stripe and database calls only).
Existing adapter syntax checked; full historical integration suite has not
been run in the partial source workspace.
