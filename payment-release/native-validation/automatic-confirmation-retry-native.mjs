import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isolatedPostgres} from './native-db.mjs';
const db=await isolatedPostgres();
try{
const a=db.admin;
await a.query(`
create role ks_auto_order_worker login;
create schema ks_auto_execution_gateway;
create table ks_auto_execution_gateway.control(singleton boolean,enabled boolean,enabled_until timestamptz);
insert into ks_auto_execution_gateway.control values(true,true,clock_timestamp()+interval '1 hour');
create table ks_auto_execution_gateway.claims(checkout_session_id text primary key,payment_intent_id text unique,owner_id uuid,claim_id uuid unique default gen_random_uuid(),claimed_at timestamptz default now());
create table ks_auto_execution_gateway.dispatch_ledger(claim_id uuid,attempt_id uuid);
create table ks_auto_execution_gateway.dispatch_policy(scope text,enabled boolean,valid_until timestamptz);
insert into ks_auto_execution_gateway.dispatch_policy values('designated_bronze_v1',true,now()+interval '1 hour');
create table public.ks_setup_order_queue(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,fulfillment_status text,currency text,tier text,connections int,duration_days int,amount_cents int,queued_at timestamptz default now());
create table public.ks_payment_receipts(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,activated boolean,expires_at timestamptz,tier text,connections int,duration_days int,amount_cents int,currency text,recorded_at timestamptz default now());
create table public.ks_setup_purchase_intents(checkout_session_id text,user_id uuid,kind text,new_service_attested boolean,source text,captured_at timestamptz);
create table public.ks_live_provisioning_attempts(attempt_id uuid primary key,checkout_session_id text,user_id uuid,payment_intent_id text,state text);
create table public.ks_live_confirmation_outbox(checkout_session_id text primary key,user_id uuid,created_at timestamptz,first_attempt_at timestamptz,sent_at timestamptz,provider_email_id text);
create function ks_auto_execution_gateway.has_public_checkout_hold(text) returns boolean language sql as 'select false';
create function ks_auto_execution_gateway.public_catalog_order(text) returns table(owner_id uuid,tier text,connections int,duration_days int,price_cents int) language sql as 'select null::uuid,null::text,null::int,null::int,null::int where false';
`);
await a.query(await readFile(new URL('../sql/ks-automatic-confirmation-retry-candidate.sql',import.meta.url),'utf8'));
await a.query('revoke all on function ks_auto_execution_gateway.claim_next() from public; grant usage on schema ks_auto_execution_gateway to ks_auto_order_worker; grant execute on function ks_auto_execution_gateway.claim_next() to ks_auto_order_worker;');
const w=await db.connect('ks_auto_order_worker'),w2=await db.connect('ks_auto_order_worker');
const tick=async(c=w)=>(await c.query('select ks_auto_execution_gateway.claim_next() as v')).rows[0].v;
const owner='00000000-0000-4000-8000-000000000002';
async function seed(s,{age='10 minutes',sent=false,complete=true,newOrder=false}={}){
 const sid='cs_live_'+s,pi='pi_'+s;
 await a.query('insert into public.ks_setup_order_queue values($1,$2,$3,true,$4,\'usd\',\'bronze\',1,30,2000,now())',[sid,pi,owner,newOrder?'awaiting_activation':'setup_complete']);
 await a.query('insert into public.ks_payment_receipts values($1,$2,$3,true,false,null,\'bronze\',1,30,2000,\'usd\',now())',[sid,pi,owner]);
 await a.query("insert into public.ks_setup_purchase_intents values($1,$2,'new_service',true,'authenticated_checkout',now()-interval '1 minute')",[sid,owner]);
 if(newOrder)return;
 const claimId=(await a.query('insert into ks_auto_execution_gateway.claims(checkout_session_id,payment_intent_id,owner_id) values($1,$2,$3) returning claim_id',[sid,pi,owner])).rows[0].claim_id;
 const attempt=(await a.query('insert into public.ks_live_provisioning_attempts values(gen_random_uuid(),$1,$2,$3,$4) returning attempt_id',[sid,owner,pi,complete?'credentials_ready':'uncertain'])).rows[0].attempt_id;
 await a.query('insert into ks_auto_execution_gateway.dispatch_ledger values($1,$2)',[claimId,attempt]);
 await a.query('insert into public.ks_live_confirmation_outbox values($1,$2,now()-$3::interval,now()-$3::interval,case when $4 then now() end,case when $4 then \'fixture_receipt\' end)',[sid,owner,age,sent]);
}
await seed('Expired',{age:'25 hours'});await seed('Sent',{sent:true});await seed('Uncertain',{complete:false});await seed('TooSoon',{age:'1 minute'});
assert.equal((await tick()).state,'no_order');
await seed('Eligible');
const results=await Promise.all([tick(),tick(w2)]);
assert.equal(results.filter(x=>x.state==='notification_retry').length,1);
assert.equal(results.filter(x=>x.state==='no_order').length,1);
const retry=results.find(x=>x.state==='notification_retry');assert.equal(retry.mayDispatch,false);assert.equal(retry.sessionId,'cs_live_Eligible');
assert.equal((await tick()).state,'no_order');
await a.query("update ks_auto_execution_gateway.claims set notification_retry_claimed_at=now()-interval '6 minutes' where checkout_session_id='cs_live_Eligible'");
assert.equal((await tick()).state,'notification_retry');
await a.query("update public.ks_live_confirmation_outbox set sent_at=now(),provider_email_id='fixture_receipt' where checkout_session_id='cs_live_Eligible'");
assert.equal((await tick()).state,'no_order');
await seed('Fresh',{newOrder:true});
assert.equal((await tick()).state,'claimed_no_dispatch');
await a.query('update ks_auto_execution_gateway.control set enabled=false');
assert.equal((await tick()).state,'locked');
await assert.rejects(()=>tick(a),/automatic_worker_identity_required/);
console.log('PASS: native PostgreSQL eligibility, concurrent claim, backoff, expiry, prior acceptance, new-order regression, locked state, and identity checks.');
}finally{await db.close()}
