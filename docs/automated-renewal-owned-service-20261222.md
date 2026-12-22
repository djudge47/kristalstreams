# Owner-linked renewal checkout composition

Follow-up to efc5ac4fbc2da275a53f694682955593ddc04c40. No release.

The existing private ks_checkout_services_snapshot RPC supplies current
Auth/link eligibility. A selected UUID's immediate predecessor is used as
the existing keyset cursor so that a matching eligible service is first in
the sorted result. The resolver also checks the exact owner/customer link
and exact customer/external-ID CRM row, selecting a deliberately limited
noncredential field list. It rechecks the private eligibility RPC after
reading CRM. The checkout candidate resolves again after provider snapshot
review to reject identity, package, price, or expiration changes before
the existing v2 checkout reserve independently verifies the line binding.

The unregistered admission route authenticates the bearer via getUser,
requires explicit production receipt and checkout gates, and composes the
owner resolver with the private checkout candidate. An injected verified
readiness policy and read-only provider adapter are mandatory. There is
still no default policy, public route registration, scheduled activation,
provider write or production setting change.

Validation: 52 fictional checkout/handoff/ownership checks plus 18 receipt
and 25 webhook regression cases (95 total). A connected read-only query
confirmed the private RPC is executable by service_role but not authenticated,
and a fictional unlinked identity returned zero services. No data was
modified. Full native integration suite/browser route remains pending.

Provider technical ticket #713180 was renewed on Dec 22 seeking the
supported active same-package extension behavior, credential/bouquet
preservation, month-end/time-zone calculation and duplicate-credit
semantics. No real renewal or provider-credit spend is authorized by this
candidate. The provider's response is required before dispatch policy.
