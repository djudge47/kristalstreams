-- Candidate only. Does not replace or enable the existing Bronze policy.
-- All package identities are verified reference data, NOT spending approvals.
-- Shared dispatch_policy remains the reseller-wide cap. A new package approval
-- must match a catalog row and the current global policy revision.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$begin
 if not exists(select 1 from public.ks_live_checkout_control where singleton and not enabled)
 or not exists(select 1 from ks_auto_execution_gateway.control where singleton and not enabled)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and not enabled)
 then raise exception 'locked_controls_required';end if;
end $$;
create table ks_auto_execution_gateway.verified_package_catalog(
 tier text not null check(tier in ('bronze','silver','gold','platinum')),
 connections integer not null check(connections between 1 and 5),
 months integer not null,
 price_cents integer not null check(price_cents>0),
 package_id text not null unique check(package_id ~ '^[1-9][0-9]{0,14}$'),
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 cost_units bigint not null check(cost_units>0),
 primary key(tier,connections),
 unique(package_id,fingerprint,cost_units),
 check(months=case tier when 'bronze' then 1 when 'silver' then 3 when 'gold' then 6 when 'platinum' then 12 end)
);
alter table ks_auto_execution_gateway.verified_package_catalog enable row level security;
revoke all on ks_auto_execution_gateway.verified_package_catalog from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_live_order_worker,ks_saved_order_worker;
insert into ks_auto_execution_gateway.verified_package_catalog(tier,connections,months,price_cents,package_id,fingerprint,cost_units) values
('bronze',1,1,2000,'2','f1cec4c8581d4e741450f3e1fe57160807cf8ee31e8c0f8db41efcff8bcbb326',1000000),
('bronze',2,1,3500,'44','9eb4c7bc30c85eaae668f2d756f17e2a9a8457214c7d699f6a066660c61365d4',2000000),
('bronze',3,1,5000,'46','e7084b45a8f12f1bb22965e56e7d2a926abfdd465fe37c96d30ff069421e12c7',3000000),
('bronze',4,1,6500,'47','e013a8435c02132537843c7ef0d5fe2033d0ea1a980aa3ecd0480eb1b4d3a31f',4000000),
('bronze',5,1,8000,'48','a1c59f0322104be3e3c90e88cf5b87e730ca2196f042f291b05abfd4004f66d1',5000000),
('silver',1,3,4500,'3','34ec8f9446cd93ef6a179cefe85b5bcfddc226795c6b884435e0e7ba15e33a5b',3000000),
('silver',2,3,7500,'60','02994b4dee623b639bb5d03667a1dd0307f43fc1f652e1b47574f73788a06195',5000000),
('silver',3,3,11000,'61','7779a3687eb5640c2b463d0929b22b7ba4267a44025b53ff71c0388e4feb9e89',8000000),
('silver',4,3,14000,'62','c2d0c2157e14da6456b5d15eff9dbc428c95d2b4209cdee6df4032140d1bee1c',10000000),
('silver',5,3,17500,'63','de0794ab6bb578315224e0fee86574275226fc9c7ae74044164acf2af7c290ad',12000000),
('gold',1,6,6000,'4','b0a4a9d4a36a296f7ef36d3e139350e56894373cc112167f467f5918988f1692',6000000),
('gold',2,6,10500,'76','7729553a0bf5d7b9197ee2a3679d2641c462e89317f28a9144af37e7132c67cd',11000000),
('gold',3,6,15000,'77','c046cadd1f208ee7d4661d96267a75e45057ec7328e148dae63284dd1405d380',15000000),
('gold',4,6,19500,'78','132208337180ae8295d65ea9350a69e22f33e1f846e4fdc1bdef31e059852d92',19000000),
('gold',5,6,24000,'79','54e455eddad11cbbbadb6fb9aed15ab533aa81e5590b0102bf92c1fb2cdf605d',24000000),
('platinum',1,12,9500,'5','c4b78a9df8cd5e8f173ec88688a158497c57ab00081fb1c39272f85eab9d180d',12000000),
('platinum',2,12,16500,'92','95023b35c2c10413b671cefbf6d574e68f907df7a154a1ee67f2042c44141d3c',22000000),
('platinum',3,12,23500,'93','f6920edcaabf1a99cab054ff9667dbd7b2acb68fcfbf5ef563ee600270853478',31000000),
('platinum',4,12,30500,'94','670cd07d3c7074c3da4769e53059f34bb0f2eb5d4c2971050941b9b9da9063e0',38000000),
('platinum',5,12,37500,'95','292665401a79e717d701825e32780fbc720f6a423fb0f773cb3a1b91a26891e7',47000000);
create table ks_auto_execution_gateway.package_approval(
 reseller_id text not null references ks_auto_execution_gateway.dispatch_policy(reseller_id) on delete restrict,
 policy_revision uuid not null,
 package_id text not null,
 fingerprint text not null,
 cost_units bigint not null,
 enabled boolean not null default false,
 primary key(reseller_id,policy_revision,package_id),
 foreign key(package_id,fingerprint,cost_units) references ks_auto_execution_gateway.verified_package_catalog(package_id,fingerprint,cost_units) on delete restrict
);
alter table ks_auto_execution_gateway.package_approval enable row level security;
revoke all on ks_auto_execution_gateway.package_approval from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker,ks_live_order_worker,ks_saved_order_worker;
-- Deliberately zero package approvals. Catalog publication never authorizes spending.
do $$begin
 if (select count(*) from ks_auto_execution_gateway.verified_package_catalog)<>20
 or exists(select 1 from ks_auto_execution_gateway.package_approval)
 then raise exception 'catalog_integrity_failure';end if;
end $$;
commit;
