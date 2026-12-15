-- Emergency stop for all new admission and automatic dispatch. Accepted paid
-- orders remain durable and must be reconciled; no data is deleted.
begin;
set local lock_timeout='5s';
update ks_auto_execution_gateway.dispatch_policy set public_checkout_enabled=false,enabled=false
 where scope='public_catalog_v1';
update ks_auto_execution_gateway.control set enabled=false where singleton;
commit;
