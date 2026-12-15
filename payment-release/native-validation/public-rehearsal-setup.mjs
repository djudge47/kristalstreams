import {readFile} from 'node:fs/promises';
import {assembleLockedInstall} from './assemble-locked-install.mjs';
export async function prepare({db,uid,admin,revision,packages,mapping,beforeInstall}){
const read=s=>readFile(new URL('../sql/'+s,import.meta.url),'utf8');
const q=async(s,args=[])=>(await db.query(s,args)).rows;
const oldTables=['ks_preview_reseller_dispatches','ks_setup_review_reseller_slots','ks_crm_renewal_reseller_slots','ks_crm_live_renewal_reseller_slots','ks_crm_order_renewal_reseller_slots','ks_paid_renewal_send_reseller_slots'];
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role ks_auto_order_worker login;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
create table public.profiles(id uuid primary key,email text,full_name text,subscription_tier text default 'basic',subscription_status text default 'inactive',active_connections integer default 0,connections_allowed integer default 1,subscription_expires_at timestamptz,stripe_checkout_session_id text,stripe_payment_intent_id text);
create table public.iptv_customers(id uuid primary key default gen_random_uuid(),external_id bigint unique,username text,customer_name text,email text,package_name text,trial boolean,connections_allowed integer,expiration_at timestamptz,renewal_at timestamptz,monthly_price numeric,payment_status text,last_payment_at timestamptz,account_status text,source text,iptv_password text,phone text);
create table public.iptv_payments(id uuid primary key default gen_random_uuid(),customer_id uuid references public.iptv_customers(id),amount numeric,payment_method text,payment_status text,paid_at timestamptz,period_start timestamptz,period_end timestamptz,reference text,notes text);
create table public.iptv_customer_activity(customer_id uuid references public.iptv_customers(id),activity_type text,title text,details text);
create table public.ks_crm_portal_links(customer_id uuid primary key references public.iptv_customers(id),user_id uuid,email_at_link text,confirmed_at_link timestamptz,external_id bigint,linked_by uuid);
create table public.ks_payment_receipts(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections integer,duration_days integer,amount_cents integer,currency text,activated boolean not null default false,expires_at timestamptz,recorded_at timestamptz not null default now());
create table public.ks_setup_order_queue(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections integer,duration_days integer,amount_cents integer,currency text,fulfillment_status text,queued_at timestamptz not null default now());
create table public.ks_paid_renewal_completions(operation_id uuid,customer_id uuid,checkout_session_id text,user_id uuid,new_expiry timestamptz,connections integer,package_name text);
create table public.ks_paid_renewal_send_operations(operation_id uuid,state text,result_expiry timestamptz);
create table public.ks_paid_renewal_provider_proofs(operation_id uuid,result_expiry timestamptz);
create table public.ks_setup_review_completions(attempt_id uuid,checkout_session_id text,user_id uuid);
create table public.ks_preview_provisioning_attempts(attempt_id uuid,state text);
create table public.ks_preview_paid_fulfillments(user_id uuid);
create table public.ks_roomba_trial_attempts(admin_id uuid);
create table public.ks_setup_purchase_intents(checkout_session_id text primary key,user_id uuid not null,kind text not null,new_service_attested boolean not null,source text not null,captured_at timestamptz default now());
create table public.ks_preview_streaming_logins(attempt_id uuid,user_id uuid,checkout_session_id text);
insert into auth.users values('${uid}','fixture@example.invalid',now(),false,null),('${admin}','admin@example.invalid',now(),false,null);
insert into public.profiles(id,email,full_name) values('${uid}','fixture@example.invalid','Fixture');
`);
for(const t of oldTables)await db.exec('create table public.'+t+'(reseller_id text primary key)');
await db.exec(await readFile(new URL('../../supabase/migrations/20261025033932_add_private_live_checkout_intent_binding.sql',import.meta.url),'utf8'));
 await db.exec('alter table public.ks_live_checkout_requests add column renewal_customer_id uuid,add column renewal_external_id bigint;create role ks_saved_order_worker;create role ks_live_order_worker;create role authenticator login noinherit;grant service_role to authenticator');
await db.exec(await read('ks-restored-function-definitions.sql'));
await db.exec("create trigger receipt_guard before update on public.ks_payment_receipts for each row execute function public.ks_guard_receipt_only_activation();create trigger crm_guard before insert or update on public.iptv_customers for each row execute function public.ks_guard_preview_paid_customer();create trigger queue_guard before insert or update or delete on public.ks_setup_order_queue for each row execute function public.ks_guard_setup_order_queue()");
for(const t of oldTables)await db.exec('create trigger old_exclusion before insert on public.'+t+' for each row execute function public.ks_guard_reseller_reservation_exclusion()');

 for(const name of ['ks-live-checkout-gateway-candidate.sql','ks-single-customer-pilot-candidate.sql','ks-live-storage-candidate.sql','ks-live-completion-candidate.sql','ks-live-credential-candidate.sql','ks-live-billing-candidate.sql','ks-live-confirmation-candidate.sql','ks-live-store-rpc-candidate.sql','ks-live-verified-confirmation-candidate.sql','ks-live-payment-status-candidate.sql','ks-verified-live-credential-candidate.sql'])await db.exec(await read(name));

 await db.exec(`create schema ks_auto_execution_gateway;create schema ks_live_execution_gateway;
 create table ks_auto_execution_gateway.control(singleton bool primary key,enabled bool not null,enabled_until timestamptz);
 insert into ks_auto_execution_gateway.control values(true,false,null);
 create table ks_live_execution_gateway.execution_control(singleton bool primary key,enabled bool,operator_id uuid);
 create table ks_auto_execution_gateway.dispatch_policy(reseller_id text primary key,enabled bool not null,sponsor_id uuid not null,revision uuid not null unique,valid_until timestamptz not null,package_id text not null,package_fingerprint text not null,max_order_units bigint not null,max_daily_units bigint not null,min_reserve_units bigint not null,max_daily_orders int not null);
 create table ks_auto_execution_gateway.verified_package_catalog(tier text,connections int,months int,price_cents int,package_id text unique,fingerprint text,cost_units bigint,primary key(tier,connections),unique(package_id,fingerprint,cost_units));
 create table ks_auto_execution_gateway.package_approval(reseller_id text,policy_revision uuid,package_id text,fingerprint text,cost_units bigint,enabled bool,primary key(reseller_id,policy_revision,package_id),foreign key(package_id,fingerprint,cost_units) references ks_auto_execution_gateway.verified_package_catalog(package_id,fingerprint,cost_units));
 create table ks_auto_execution_gateway.claims(checkout_session_id text primary key,payment_intent_id text unique,owner_id uuid,claim_id uuid default gen_random_uuid() unique,claimed_at timestamptz default now());
 create table ks_auto_execution_gateway.dispatch_ledger(claim_id uuid primary key,attempt_id uuid unique,reseller_id text,policy_revision uuid,sponsor_id uuid,approval_hash text unique,cost_units bigint,authorized_at timestamptz default now());
`);
 await q('insert into ks_live_execution_gateway.execution_control values(true,false,$1)',[admin]);
 await q("insert into ks_auto_execution_gateway.dispatch_policy values('123',false,$1,$2,now()+interval '4 hours','1000',$3,1000000,3000000,2000000,3)",[admin,revision,'a'.repeat(64)]);
 for(const entry of mapping.entries){const pkg=entry.provider, row=packages.find(p=>p.id===pkg.id); const price=entry.customerPriceCents; if(!Number.isInteger(price)) throw Error('missing approved price');const units=Number(row.paid.credits)*1000000;await q('insert into ks_auto_execution_gateway.verified_package_catalog values($1,$2,$3,$4,$5,$6,$7)',[entry.tier,entry.connections,row.paid.count,price,pkg.id,pkg.fingerprint,units]);await q("insert into ks_auto_execution_gateway.package_approval values('123',$1,$2,$3,$4,true)",[revision,pkg.id,pkg.fingerprint,units]);}

 // Fixture grants mirror audited live service permissions and proposed new narrowly scoped grants.
 await db.exec(`grant execute on function public.ks_read_verified_live_payment_status(uuid,text,text,integer,text,integer),public.ks_record_paid_checkout(text,text,uuid,boolean,text,integer,integer,integer,text),public.ks_paid_order_route_candidate(text),public.ks_assert_preview_new_customer(uuid) to service_role;
 revoke execute on function public.ks_reserve_live_checkout_request(uuid,uuid,text,integer,text,text,text),public.ks_bind_live_checkout_request(uuid,uuid,text) from service_role;
 grant select,insert,update,delete on public.iptv_customer_activity,public.iptv_customers,public.iptv_payments,public.ks_payment_receipts,public.profiles to service_role;
 grant select,insert on public.ks_crm_portal_links,public.ks_preview_paid_fulfillments,public.ks_preview_streaming_logins,public.ks_setup_order_queue,public.ks_setup_purchase_intents to service_role;
 grant select on public.ks_live_checkout_requests,public.ks_paid_renewal_completions,public.ks_paid_renewal_provider_proofs,public.ks_paid_renewal_send_operations,public.ks_setup_review_completions to service_role;
 grant select,insert,update on public.ks_preview_provisioning_attempts,public.ks_roomba_trial_attempts to service_role;
 grant usage on schema auth to service_role;
 grant update(fulfillment_status) on public.ks_setup_order_queue to service_role;
 grant select(id,email,email_confirmed_at,is_anonymous,banned_until) on auth.users to service_role;
 `);
 if(beforeInstall)await beforeInstall(db);
 await db.exec(await assembleLockedInstall());
 return {q};
}
