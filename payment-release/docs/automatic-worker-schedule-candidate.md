# Automatic worker schedule candidate

Base: 50ee56acecc99f7beba8f616d72ffe7f8d11a86a (tested confirmation-only retry).
Use existing authenticated GET /api/ks-auto-order every five minutes. No new
service, endpoint, customer feature, secrets or dependency. Webhook wake is
unchanged. The route fails closed unless KS_AUTO_SCHEDULE_ENABLED=true and the
existing automatic production gates pass; the build rejects an enabled schedule
outside production automatic mode. Existing CRON_SECRET is kept private.
The existing database control and idempotency rules remain authoritative.

Local fixture checked the exact schedule and existing auth/phase boundaries,
including absent and false scheduling flag; no DB, Stripe, XUI or mail requests.
No live deployment or schedule registered. Vercel Hobby legacy cron supports only
daily schedules and is non-commercial. A plan supporting commercial operation
and five-minute cron must be confirmed before deployment. Do not upgrade billing
automatically. Do not deploy this vercel.json to Hobby to test it.

Release sequence, after explicit authorization: deploy with schedule gate unset;
verify the intended production deployment and disabled worker route; apply the
reviewed confirmation-retry migration with gates closed; verify exact privileges
and current automatic control, queue/outbox and policy; activate the schedule
gate only for the verified release and observe the first tick. Keep paid
admission closed until full acceptance; never reset historical expired email
attempts or allow automatic retries of uncertain provider dispatches. Renewals
remain separately unresolved. Neither a successful build nor a 200 response
alone proves live fulfillment or inbox delivery.
