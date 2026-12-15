// Isolated synthetic fixture on native PostgreSQL 15.14; never contacts production.
// Runs admission, ACL and real concurrent session checks.
import assert from 'node:assert/strict';
import {runConcurrentChecks} from './native-concurrent-checks.mjs';
import {readFile} from 'node:fs/promises';
import {isolatedPostgres} from './native-db.mjs';
const native=await isolatedPostgres();
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
const db={query:(...args)=>native.admin.query(...args),exec:s=>native.admin.query(s),close:()=>native.close()}, sponsor='11111111-1111-4111-8111-111111111111',revision='11111111-1111-4111-8111-222222222222',reseller='123';
const user=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
const request=n=>'33333333-3333-4333-8333-'+String(n).padStart(12,'0');
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const plan=(tier,connections)=>({tier,connections,months:retailPlans[tier].months,price:retailPlans[tier].prices[connections-1],
 id:String(retailPlans[tier].months*10+connections),fingerprint:'a'.repeat(64),cost:costs[tier][connections-1]*1000000});
const file=p=>readFile(new URL(p,new URL('../scripts/',import.meta.url)),'utf8');
const q=async(sql,args=[])=> (await db.query(sql,args)).rows;
let n=0;
async function check(label,fn){await db.exec('begin');try{await fn();n++;console.log('PASS '+label);}finally{await db.exec('rollback');}}
const reserve=(tier,connections,owner=1,balance=100000000,override={})=>{
 const p={...plan(tier,connections),...override};
 return q(`select public.ks_reserve_public_new_checkout($1::uuid,$2::uuid,$3::text,$4::integer,'new_service','https://kristalstream.com',$5::text,$6::text,$7::text,$8::text,$9::bigint,$10::bigint,clock_timestamp()-make_interval(secs=>$11::double precision)) as v`,
 [user(owner),request(owner),tier,connections,`fixture${owner}@example.invalid`,reseller,p.id,p.fingerprint,p.cost,balance,p.age??1]);
};
const bind=(owner=1,sid='cs_live_Fixture')=>q('select public.ks_bind_public_new_checkout($1::uuid,$2::uuid,$3::text) as v',[user(owner),request(owner),sid]);
const counts=async()=> (await q(`select (select count(*)::int from ks_auto_execution_gateway.public_checkout_holds) as holds,
 (select count(*)::int from public.ks_live_checkout_requests) as requests`))[0];
try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role ks_saved_order_worker;create role ks_live_order_worker;create role ks_auto_order_worker login;create role authenticator login;grant service_role,anon,authenticated to authenticator;
 create schema auth;create schema ks_auto_execution_gateway;create schema ks_live_execution_gateway;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
 create table public.profiles(id uuid primary key,email text,subscription_status text,active_connections int,subscription_expires_at timestamptz,stripe_checkout_session_id text,stripe_payment_intent_id text);
 create table public.ks_crm_portal_links(user_id uuid);
 create table public.ks_payment_receipts(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections int,duration_days int,amount_cents int,currency text,activated bool,expires_at timestamptz,recorded_at timestamptz);
 create table public.ks_setup_purchase_intents(checkout_session_id text primary key,user_id uuid,kind text,new_service_attested bool,source text,captured_at timestamptz);
 create table public.ks_setup_order_queue(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode bool,tier text,connections int,duration_days int,amount_cents int,currency text,fulfillment_status text,queued_at timestamptz);
 create table public.ks_roomba_trial_attempts(admin_id uuid);create table public.ks_preview_paid_fulfillments(user_id uuid);create table public.iptv_customers(id uuid primary key default gen_random_uuid(),email text);
 create table public.ks_live_provisioning_attempts(attempt_id uuid primary key,checkout_session_id text,user_id uuid,payment_intent_id text,binding_hash text,claim_token uuid,reseller_id text,package_id text,package_months int,connections int,credit_cost_units bigint,package_fingerprint text,state text,updated_at timestamptz);
 create table public.ks_live_reseller_dispatches(attempt_id uuid,approval_hash text,approval_expires_at timestamptz);
 create table ks_auto_execution_gateway.control(singleton bool primary key,enabled bool not null,enabled_until timestamptz);
 insert into ks_auto_execution_gateway.control values(true,false,null);
 create table ks_live_execution_gateway.execution_control(singleton bool primary key,enabled bool,operator_id uuid);
 create table ks_auto_execution_gateway.dispatch_policy(reseller_id text primary key,enabled bool not null,sponsor_id uuid not null,revision uuid not null unique,valid_until timestamptz not null,package_id text not null,package_fingerprint text not null,max_order_units bigint not null,max_daily_units bigint not null,min_reserve_units bigint not null,max_daily_orders int not null);
 create table ks_auto_execution_gateway.verified_package_catalog(tier text,connections int,months int,price_cents int,package_id text unique,fingerprint text,cost_units bigint,primary key(tier,connections),unique(package_id,fingerprint,cost_units));
 create table ks_auto_execution_gateway.package_approval(reseller_id text,policy_revision uuid,package_id text,fingerprint text,cost_units bigint,enabled bool,primary key(reseller_id,policy_revision,package_id),foreign key(package_id,fingerprint,cost_units) references ks_auto_execution_gateway.verified_package_catalog(package_id,fingerprint,cost_units));
 create table ks_auto_execution_gateway.claims(checkout_session_id text primary key,payment_intent_id text unique,owner_id uuid,claim_id uuid default gen_random_uuid() unique,claimed_at timestamptz default now());
 create table ks_auto_execution_gateway.dispatch_ledger(claim_id uuid primary key,attempt_id uuid unique,reseller_id text,policy_revision uuid,sponsor_id uuid,approval_hash text unique,cost_units bigint,authorized_at timestamptz default now());
 `);
 await db.exec(await file('../../supabase/migrations/20261025033932_add_private_live_checkout_intent_binding.sql'));
 await db.exec("alter table public.ks_live_checkout_requests add column renewal_customer_id uuid references public.iptv_customers(id) on delete restrict,add column renewal_external_id bigint;alter table public.ks_live_checkout_requests drop constraint ks_live_checkout_requests_binding_version_check,add constraint ks_live_checkout_requests_binding_version_check check(binding_version in (1,2)),add constraint ks_live_checkout_service_binding_check check(binding_version=1 and renewal_customer_id is null and renewal_external_id is null or binding_version=2 and kind='renewal' and renewal_customer_id is not null and renewal_external_id>0)");
 await db.exec(await readFile(new URL('live-baseline-checkout-functions.sql',import.meta.url),'utf8'));
 await db.exec(await file('../sql/ks-live-checkout-gateway-candidate.sql'));
 await db.exec(await file('../sql/ks-single-customer-pilot-candidate.sql'));
 await q('insert into auth.users values($1,$2,now(),false,null)',[sponsor,'operator@example.invalid']);
 await q('insert into ks_live_execution_gateway.execution_control values(true,false,$1)',[sponsor]);
 for(let x=1;x<=5;x++){await q('insert into auth.users values($1,$2,now(),false,null)',[user(x),`fixture${x}@example.invalid`]);await q("insert into public.profiles values($1,$2,'inactive',0,null,null,null)",[user(x),`fixture${x}@example.invalid`]);}
 await q("insert into ks_auto_execution_gateway.dispatch_policy values($1,false,$2,$3,now()+interval '4 hours','11',$4,1000000,3000000,2000000,3)",[reseller,sponsor,revision,'a'.repeat(64)]);
 for(const tier of Object.keys(retailPlans))for(let c=1;c<=5;c++){const p=plan(tier,c);await q('insert into ks_auto_execution_gateway.verified_package_catalog values($1,$2,$3,$4,$5,$6,$7)',[tier,c,p.months,p.price,p.id,p.fingerprint,p.cost]);await q('insert into ks_auto_execution_gateway.package_approval values($1,$2,$3,$4,$5,true)',[reseller,revision,p.id,p.fingerprint,p.cost]);}
 await db.exec(await file('../sql/ks-public-catalog-admission-candidate.sql'));
 await db.exec(await file('../sql/ks-public-catalog-worker-gateway-candidate.sql'));
 await db.exec('revoke execute on function public.ks_reserve_live_checkout_request(uuid,uuid,text,integer,text,text,text),public.ks_bind_live_checkout_request(uuid,uuid,text) from service_role');
 await check('new SQL compiles with both gates locked and no RPC privilege grants',async()=>{
  assert.deepEqual(await counts(),{holds:0,requests:0});
  for(const role of ['anon','authenticated','service_role','ks_auto_order_worker']){
   const x=await q("select has_function_privilege($1,'public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamp with time zone)','EXECUTE') as reserve,has_function_privilege($1,'public.ks_bind_public_new_checkout(uuid,uuid,text)','EXECUTE') as bind,has_table_privilege($1,'ks_auto_execution_gateway.public_checkout_holds','SELECT') as read_holds",[role]);
   assert.deepEqual(x[0],{reserve:false,bind:false,read_holds:false});
   const y=await q("select has_function_privilege($1,'public.ks_public_checkout_recovery_candidates(uuid,uuid)','EXECUTE') as candidates,has_function_privilege($1,'public.ks_release_expired_public_checkout(uuid,uuid,text,timestamp with time zone)','EXECUTE') as release,has_table_privilege($1,'ks_auto_execution_gateway.public_checkout_releases','SELECT') as read_releases",[role]);
   assert.deepEqual(y[0],{candidates:false,release:false,read_releases:false});
  }
 });
 await check('live controls default locked',async()=>{await assert.rejects(()=>reserve('bronze',1),/public_checkout_locked/);});
 // Only synthetic fixture control changes. No hosted database or actual policy touched.
 await db.exec("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()+interval '4 hours';update ks_auto_execution_gateway.dispatch_policy set scope='public_catalog_v1',enabled=true,public_checkout_enabled=true,max_order_units=47000000,max_daily_units=47000000,min_reserve_units=2000000,max_daily_orders=3");
 for(const tier of Object.keys(retailPlans))for(let c=1;c<=5;c++)await check(tier+' '+c+' exact credit hold precedes checkout binding',async()=>{
  const p=plan(tier,c),r=(await reserve(tier,c,1,p.cost+2000000))[0].v;
  assert.equal(r.amount_cents,p.price);assert.equal(r.tier,tier);assert.equal(r.connections,c);assert.equal(r.checkout_session_id,null);
  assert.deepEqual(await counts(),{holds:1,requests:1});assert.deepEqual((await reserve(tier,c,1,p.cost+2000000))[0].v,r);
  const b=(await bind())[0].v;assert.equal(b.request.checkout_session_id,'cs_live_Fixture');
  assert.equal((await q("select cost_units::int as cost from ks_auto_execution_gateway.public_catalog_order('cs_live_Fixture')"))[0].cost,p.cost);
  assert.equal((await q("select ks_auto_execution_gateway.has_public_checkout_hold('cs_live_Fixture') as v"))[0].v,true);
 });
 await check('largest plan fails below exact two-credit reserve',async()=>{await assert.rejects(()=>reserve('platinum',5,1,48999999),/capacity_unavailable/);});
 await check('daily total cannot exceed 47 credits',async()=>{await reserve('gold',5,1);await assert.rejects(()=>reserve('gold',5,2),/capacity_unavailable/);});
 await check('three order ceiling prevents fourth reservation',async()=>{for(let i=1;i<=3;i++)await reserve('bronze',1,i);await assert.rejects(()=>reserve('bronze',1,4),/capacity_unavailable/);});
 await check('outstanding holds reduce spendable provider balance',async()=>{await reserve('bronze',2,1,5000000);await assert.rejects(()=>reserve('bronze',2,2,5000000),/capacity_unavailable/);});
 await check('modified cost fails closed',async()=>{await assert.rejects(()=>reserve('bronze',1,1,100000000,{cost:2000000}),/public_package_requires_review/);});
 await check('different package fingerprint fails closed',async()=>{await assert.rejects(()=>reserve('bronze',1,1,100000000,{fingerprint:'b'.repeat(64)}),/public_package_requires_review/);});
 await check('stale provider quote is rejected',async()=>{await assert.rejects(()=>reserve('bronze',1,1,100000000,{age:31}),/fresh_provider_quote_required/);});
 await check('missing package approval cannot open Stripe',async()=>{await db.exec("update ks_auto_execution_gateway.package_approval set enabled=false where package_id='11'");await assert.rejects(()=>reserve('bronze',1),/public_package_requires_review/);});
 await check('expired or near expiry policy denied',async()=>{await db.exec("update ks_auto_execution_gateway.dispatch_policy set valid_until=now()+interval '10 minutes'");await assert.rejects(()=>reserve('bronze',1),/public_checkout_locked/);});
 await check('existing customer is ineligible',async()=>{await q("update public.profiles set subscription_status='active' where id=$1",[user(1)]);await assert.rejects(()=>reserve('bronze',1),/new_service_checkout_requires_review/);});
 await check('binding cannot adopt unrelated checkout without hold',async()=>{await assert.rejects(()=>bind(),/public_checkout_denied/);});
 await check('policy disabled after reservation cannot bind a new session',async()=>{await reserve('gold',1);await db.exec("update ks_auto_execution_gateway.dispatch_policy set public_checkout_enabled=false");await assert.rejects(()=>bind(),/public_checkout_locked/);});
 await check('hold counts once after conversion to ledger; uncertain state remains outstanding',async()=>{
  await reserve('gold',5);await bind();
  const claim='44444444-4444-4444-8444-444444444444',attempt='55555555-5555-4555-8555-555555555555';
  await q("insert into ks_auto_execution_gateway.claims(checkout_session_id,payment_intent_id,owner_id,claim_id) values('cs_live_Fixture','pi_Fixture',$1,$2)",[user(1),claim]);
  await q("insert into public.ks_live_provisioning_attempts(attempt_id,checkout_session_id,state,updated_at) values($1,'cs_live_Fixture','dispatching',now())",[attempt]);
  await q("insert into ks_auto_execution_gateway.dispatch_ledger(claim_id,attempt_id,reseller_id,cost_units,authorized_at) values($1,$2,$3,24000000,now()-interval '2 days')",[claim,attempt,reseller]);
  const read=()=>q("select used_units::int,used_orders::int,outstanding_units::int from ks_auto_execution_gateway.public_catalog_budget($1,null,null)",[reseller]);
  assert.deepEqual((await read())[0],{used_units:24000000,used_orders:1,outstanding_units:24000000});
  await db.exec("update public.ks_live_provisioning_attempts set state='credentials_ready'");
  assert.deepEqual((await read())[0],{used_units:24000000,used_orders:1,outstanding_units:0});
 });
 const recovery=()=>q('select public.ks_public_checkout_recovery_candidates($1,$2) as v',[user(1),request(1)]);
 const release=(sid='cs_live_Fixture',age=1)=>q("select public.ks_release_expired_public_checkout($1,$2,$3,clock_timestamp()-make_interval(secs=>$4::double precision)) as v",[user(1),request(1),sid,age]);
 // Fixture-only time travel; the actual immutable trigger is never disabled in release SQL.
 const expire=async()=>{await db.exec("alter table public.ks_live_checkout_requests disable trigger ks_live_checkout_request_history;update public.ks_live_checkout_requests set created_epoch=floor(extract(epoch from clock_timestamp()))-7200,expires_epoch=floor(extract(epoch from clock_timestamp()))-3600;alter table public.ks_live_checkout_requests enable trigger ks_live_checkout_request_history");};
 const budget=()=>q("select used_units::int,used_orders::int,outstanding_units::int from ks_auto_execution_gateway.public_catalog_budget($1,null,null)",[reseller]);
 await check('unexpired and unbound requests cannot be released',async()=>{
  await reserve('bronze',1);await db.exec('savepoint notbound');await assert.rejects(()=>release(),/checkout_recovery_denied/);await db.exec('rollback to savepoint notbound');await bind();await assert.rejects(()=>release(),/checkout_recovery_denied/);
 });
 await check('expired unbound request is retained and never listed',async()=>{
  await reserve('bronze',1);await expire();assert.deepEqual((await recovery())[0].v.candidates,[]);
  assert.equal((await budget())[0].used_units,1000000);await assert.rejects(()=>release(),/checkout_recovery_denied/);
 });
 await check('expired bound request is listed and release restores capacity; original binding remains immutable',async()=>{
  await reserve('gold',5);await bind();await expire();
  assert.equal((await recovery())[0].v.candidates[0].checkout_session_id,'cs_live_Fixture');
  assert.equal((await budget())[0].used_units,24000000);
  assert.deepEqual((await release())[0].v,{request_id:request(1),checkout_session_id:'cs_live_Fixture'});
  assert.deepEqual((await release())[0].v,{request_id:request(1),checkout_session_id:'cs_live_Fixture'});
  assert.deepEqual((await budget())[0],{used_units:0,used_orders:0,outstanding_units:0});
  assert.deepEqual(await counts(),{holds:1,requests:1});
  assert.equal((await recovery())[0].v.released.request_id,request(1));
  assert.equal((await q("select ks_auto_execution_gateway.has_public_checkout_hold('cs_live_Fixture') as v"))[0].v,true);
  assert.equal((await q("select * from ks_auto_execution_gateway.public_catalog_order('cs_live_Fixture')")).length,0);
  // Same customer may reserve a different request; old IDs stay disqualified.
  const p=plan('bronze',1);
  const newRow=(await q("select public.ks_reserve_public_new_checkout($1,$2,'bronze',1,'new_service','https://kristalstream.com',$3,$4,$5,$6,$7,100000000,clock_timestamp()-interval '1 second') as v",[user(1),request(5),'fixture1@example.invalid',reseller,p.id,p.fingerprint,p.cost]))[0].v;
  assert.equal(newRow.request_id,request(5));assert.equal((await budget())[0].used_units,1000000);
 });
 await check('wrong session and stale proof are denied',async()=>{
  await reserve('bronze',1);await bind();await expire();
  await db.exec('savepoint wrongsid');await assert.rejects(()=>release('cs_live_Wrong'),/checkout_recovery_denied/);await db.exec('rollback to savepoint wrongsid');
  await assert.rejects(()=>release('cs_live_Fixture',31),/checkout_recovery_denied/);
 });
 await check('a durable receipt blocks release even after expiry',async()=>{
  await reserve('bronze',1);await bind();await expire();
  await q("insert into public.ks_payment_receipts(checkout_session_id,user_id,livemode) values('cs_live_Fixture',$1,true)",[user(1)]);
  assert.deepEqual((await recovery())[0].v.candidates,[]);
  await assert.rejects(()=>release(),/checkout_recovery_denied/);
 });
 await check('released request cannot be rebound',async()=>{
  await reserve('bronze',1);await bind();await expire();await release();await assert.rejects(()=>bind(),/new_service_checkout_requires_review/);
 });
 await check('non-worker cannot call automatic claim gateway',async()=>{await assert.rejects(()=>q('select ks_auto_execution_gateway.claim_next()'),/automatic_worker_identity_required/);});
 console.log('PASS '+n+' native PostgreSQL 15.14 admission/capacity fixture groups; no external requests, no Stripe payment or provider credits.');
 await runConcurrentChecks({native,db,q,plan,user,request,reseller,revision,sponsor,counts});

}finally{await db.close();}
