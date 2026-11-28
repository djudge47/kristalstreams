-- Restores server-only test checkout binding. No live checkout permissions or browser grants.
grant insert on public.ks_checkout_requests,public.ks_setup_purchase_intents to service_role;
grant update(checkout_session_id,bound_at) on public.ks_checkout_requests to service_role;
grant execute on function public.ks_reserve_checkout_request(uuid,uuid,text,integer,text,text,text),public.ks_bind_checkout_request(uuid,uuid,text) to service_role;
