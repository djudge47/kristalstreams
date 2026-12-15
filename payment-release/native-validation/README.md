# Isolated native release verification

Run from a Linux x64 checkout with Node 24, npm, OpenSSL and local loopback TCP available. These fixtures never use production credentials or connect to remote databases or payment, provider or mail services. The PostgreSQL binary is pinned to version 15.14, and each cluster is temporary, loopback-only and removed after use. All customer records and payments are synthetic. The retained baseline checkout functions are schema-only definitions inspected from the live database, not a live data dump.

From the repository root:
```sh
npm ci --ignore-scripts
cd payment-release/native-validation
npm ci --ignore-scripts
(cd node_modules/@embedded-postgres/linux-x64 && node scripts/hydrate-symlinks.js)
node native-admission.mjs
node public-rehearsal.mjs
```

The rehearsal uses the source checkout/webhook/worker runtime, native separate DB sessions and local TLS, and mock external provider/Stripe/mail boundaries. It does not exercise deployed HTTP, live authentication, a real provider API or the live Stripe endpoint. The fixture includes relevant live baseline function definitions and ACLs, but is not a full production schema clone.

To generate the reviewed locked-only installation SQL for inspection:
```sh
node assemble-locked-install.mjs > locked-install-review.sql
```
The assembler emits the three candidate files with their SHA-256 hashes in one transaction with bounded lock/statement timeouts. It does not connect to a DB or execute SQL. Live deployment and policy activation require separate authorization, current live preflight and an approved rollback.

For the never-activated, empty-hold installation only, verify the exact baseline gateway definitions against the live function hashes and run:
```sh
node native-rollback.mjs
node assemble-locked-rollback.mjs > locked-rollback-review.sql
```
The rollback assembler does not execute SQL. The rollback refuses any active admission/dispatch control, public-policy revision, captured hold or unresolved live order. Native testing verifies restoration of functions, ACLs, policy and approval rows from the fixture. Do not run it after admitting real orders; use admission/dispatch emergency locks and reconcile accepted orders instead.
