-- Stops only NEW customer checkouts; preserves approved dispatch/receipt
-- reconciliation for already accepted orders. Never delete checkout holds.
begin;
set local lock_timeout='5s';
update ks_auto_execution_gateway.dispatch_policy set public_checkout_enabled=false
 where scope='public_catalog_v1' and public_checkout_enabled;
commit;
