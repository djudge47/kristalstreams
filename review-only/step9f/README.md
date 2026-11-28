# Restricted sandbox review reservation — Step 9F draft

Not installed, not a migration, not callable by service_role or a browser. No deployment, no payment or provider operation. This file proposes a private invoker wrapper that rechecks exact sandbox receipt/queue/route/checkout/intent/confirmed owner/current review policy before the existing atomic reserve-only function. It does not grant authorization to dispatch or settle. The underlying generic provisioning write RPCs stay revoked.

Outstanding before installation: full positive and negative isolated PostgreSQL 15.14 cases using actual recovery definitions, verify additional role/table permissions and RLS, establish trusted settlement and provider evidence adapters, reviewed execution-role design (no broad service_role regrant), cross-protocol lock and expiry coverage. The current checkout is pinned to requires_review; neither existing receipt may be repurposed. A new authenticated test checkout admission and explicitly authorized bounded policy are prerequisites. No credit cost or balance has been retrieved or approved.

Connected read-only checks on 2026-11-28: both sandbox checkout bindings version 1 / requires_review; Bronze missing saved route, Silver manual_review. Neither can reserve or dispatch. No records modified.
