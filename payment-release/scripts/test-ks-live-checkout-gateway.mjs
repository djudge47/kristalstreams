import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(),u='11111111-1111-4111-8111-111111111111',r='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
let n=0;async function check(name,fn){await fn();n++;console.log('PASS '+name);}
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create role ks_saved_order_worker;create role ks_live_order_worker;create role authenticator;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
 create table public.profiles(id uuid primary key,email text,subscription_status text,active_connections int,subscription_expires_at timestamptz,stripe_checkout_session_id text,stripe_payment_intent_id text);
 create table public.ks_crm_portal_links(user_id uuid);
 create table public.ks_payment_receipts(user_id uuid,livemode boolean);
 create table public.ks_setup_purchase_intents(checkout_session_id text primary key,user_id uuid,kind text,new_service_attested boolean,source text,captured_at timestamptz);
 create function public.ks_assert_preview_new_customer(uuid) returns boolean language sql as $$select true$$;
 insert into auth.users values('${u}','fixture@example.invalid',now(),false,null);
 insert into public.profiles values('${u}','fixture@example.invalid','inactive',0,null,null,null);`);
 const existing=await readFile(new URL('../../supabase/migrations/20261025033932_add_private_live_checkout_intent_binding.sql',import.meta.url),'utf8');
 await db.exec(existing);
 await db.exec(await readFile(new URL('../sql/ks-live-checkout-gateway-candidate.sql',import.meta.url),'utf8'));
 const reserve=(id=r,kind='new_service',email='fixture@example.invalid')=>db.query("select public.ks_reserve_verified_new_checkout($1::uuid,$2::uuid,'bronze',1,$3::text,'https://kristalstream.com',$4::text) as v",[u,id,kind,email]);
 const bind=(id=r,s='cs_live_Fixture')=>db.query('select public.ks_bind_verified_new_checkout($1::uuid,$2::uuid,$3::text) as v',[u,id,s]);
 await check('control and all gateway grants locked by default',async()=>{await assert.rejects(()=>reserve(),/live_checkout_locked/);await assert.rejects(()=>bind(),/live_checkout_locked/);for(const role of ['anon','authenticated','service_role','ks_saved_order_worker','ks_live_order_worker','authenticator'])for(const fn of ['ks_reserve_verified_new_checkout(uuid,uuid,text,integer,text,text,text)','ks_bind_verified_new_checkout(uuid,uuid,text)','ks_assert_live_new_checkout_owner(uuid,uuid,text)'])assert.equal((await db.query("select has_function_privilege($1,'public.'||$2,'EXECUTE') as v",[role,fn])).rows[0].v,false);});
 await db.exec(await readFile(new URL('../sql/ks-single-customer-pilot-candidate.sql',import.meta.url),'utf8'));
 await check('pilot denies even enabled checkout without designated owner',async()=>{await db.exec('update public.ks_live_checkout_control set enabled=true');await assert.rejects(()=>reserve(),/live_checkout_locked/);await db.exec('update public.ks_live_checkout_control set enabled=false');});
 await check('pilot rejects wrong customer and expired authorization',async()=>{await db.exec("update public.ks_live_checkout_control set enabled=true,pilot_owner='"+u+"',pilot_until=now()-interval '1 minute'");await assert.rejects(()=>reserve(),/live_checkout_locked/);await db.exec("update public.ks_live_checkout_control set pilot_until=now()+interval '30 minutes'");const call=()=>db.query("select public.ks_reserve_verified_new_checkout($1::uuid,$2::uuid,'bronze',1,'new_service','https://kristalstream.com','other@example.invalid')",[other,r]);await assert.rejects(call,/pilot_customer_required/);await db.exec("update public.ks_live_checkout_control set enabled=false");});
 await check('pilot permits only one Bronze connection and exact $20 price',async()=>{await db.exec("update public.ks_live_checkout_control set enabled=true");await assert.rejects(()=>db.query("select public.ks_reserve_verified_new_checkout($1::uuid,$2::uuid,'silver',1,'new_service','https://kristalstream.com','fixture@example.invalid')",[u,r]),/new_service_checkout_required/);await assert.rejects(()=>db.query("select public.ks_reserve_verified_new_checkout($1::uuid,$2::uuid,'bronze',2,'new_service','https://kristalstream.com','fixture@example.invalid')",[u,r]),/new_service_checkout_required/);await db.exec("update public.ks_live_checkout_control set enabled=false");});
 await db.exec('update public.ks_live_checkout_control set enabled=true');
 await check('renewal and mismatched owner email denied',async()=>{await assert.rejects(()=>reserve(r,'renewal'),/new_service_checkout_required/);await assert.rejects(()=>reserve(r,'new_service','different@example.invalid'),/new_service_checkout_requires_review/);});
 await check('existing service or CRM link prevents admission',async()=>{await db.exec("begin;update public.profiles set subscription_status='active'");try{await assert.rejects(()=>reserve(),/new_service_checkout_requires_review/);}finally{await db.exec('rollback');}await db.exec("begin;insert into public.ks_crm_portal_links values('"+u+"')");try{await assert.rejects(()=>reserve(),/new_service_checkout_requires_review/);}finally{await db.exec('rollback');}});
 await check('one immutable request per owner with exact retry',async()=>{const a=(await reserve()).rows[0].v,b=(await reserve()).rows[0].v;assert.deepEqual(a,b);await assert.rejects(()=>reserve(other),/new_service_checkout_requires_review/);});
 await check('binding rechecks eligibility and prevents replacement',async()=>{await db.exec("begin;update public.profiles set subscription_status='active'");try{await assert.rejects(()=>bind(),/new_service_checkout_requires_review/);}finally{await db.exec('rollback');}const a=(await bind()).rows[0].v;assert.equal(a.request.checkout_session_id,'cs_live_Fixture');assert.deepEqual((await bind()).rows[0].v,a);await assert.rejects(()=>bind(r,'cs_live_Different'),/checkout_session_binding_changed/);});
 await check('paid receipt blocks new checkout even for same request',async()=>{await db.exec("insert into public.ks_payment_receipts values('"+u+"',true)");await assert.rejects(()=>reserve(),/new_service_checkout_requires_review/);});
 await db.exec('update public.ks_live_checkout_control set enabled=false');await check('relock blocks existing request',async()=>{await assert.rejects(()=>reserve(),/live_checkout_locked/);await assert.rejects(()=>bind(),/live_checkout_locked/);});
 console.log('PASS '+n+' isolated checkout gateway checks; no real checkout or production writes');
}finally{await db.close();}
