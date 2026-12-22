# Automated renewal payment handoff candidate

Follow-up to f817ca1bd0414a7b76b952d89892b1ad7cf6c096. No deployment or
connected database changes are included.

The production webhook previously rejected every renewal binding before
recording a receipt. The isolated branch now supports explicit v2 renewal
bindings behind a separate `KS_RENEWAL_RECEIPT_HANDOFF_ENABLED` flag and
the existing live receipt-only controls. Default new-service handling remains
unchanged; the renewal-specific response never wakes the new-service worker.
The checkout candidate also requires these receipt gates, and now stores the
canonical apex HTTPS return origin required by the checkout table constraint.

The signed webhook retrieves the official Stripe session, verifies the private
checkout binding and captured purchase intent, verifies charge settlement
(including no refunds or dispute), records the durable receipt, routes the
existing paid order, and prepares the current service review. Stale ownership
routes to review; paid completion replays do not reopen work. RPC failure
after payment recording leaves the same reference retryable. The provider is
not contacted during webhook acknowledgement.

A separate private review worker accepts a trusted persisted operation and
uses the existing independent provider snapshot plus pre/post current-binding
checks. It accepts only the same package, term and connections for further
policy review. Its result always denies dispatch.

No paid checkout UI, scheduled renewal executor, renewal activation,
provider write or credit expenditure is enabled here. General same-package
expiry extension and credential preservation semantics are not yet verified.
The existing controlled reset policy is not a substitute. A supported
provider extension contract and an atomic, budgeted execution-and-completion
policy are prerequisites before the first payable renewal is admitted.

Validation: 34 focused fictional checkout/handoff cases, plus the existing
18 receipt and 25 webhook fixture cases (77 total). Production integration
syntax was checked; a full repository build and connected/native SQL suite
were not run in the partial source workspace.
