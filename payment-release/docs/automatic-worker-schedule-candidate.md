# Automatic worker schedule candidate (Hobby preview)

Base: d5572551199174c55b22c27aeda0f96bc9432311. Replaces the unreleased
legacy cron definition with Vercel Schedules public beta. The existing
authenticated GET /api/ks-auto-order runs on a 15-minute UTC cadence,
at most 2,976 nominal runs per 31 days, leaving headroom under the published
5,000 runs per team/month Hobby cap. Other team jobs share the quota; timing
has a Hobby jitter window and path invocations are not guaranteed to retry.
The existing signed Stripe webhook remains the immediate trigger.

The runtime and build gate KS_AUTO_SCHEDULE_ENABLED is unchanged and unset
in preview; preview is locked, no customer/provider/payment/email operations
are authorized. Existing CRON_SECRET is private, never expose it. Configure
separate preview credentials only if a later authenticated fixture requires
them. Preview static schedules start inactive by default. No production
activation, billing change, provider dispatch, checkout opening or customer
email is authorized by this candidate. Verify schedule registration and
preview lock; do not interpret a deployment build as a successful scheduler
invocation. Before any live paid operation, confirm hosting eligibility,
remaining quota, automatic controls, migration, exact privileges and release
authorization. Do not reset historical expired email attempts or automatically
retry uncertain provider dispatches; renewals remain a separate validation.
