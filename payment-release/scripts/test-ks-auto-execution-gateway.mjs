// Native PostgreSQL isolated rehearsal for the dedicated worker admission boundary.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export async function testAutomaticGateway(sql,query){
 sql(`create role anon; create role authenticated; create role service_role bypassrls;
 create table public.ks_setup_order_queue(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections int,duration_days int,amount_cents int,currency text,fulfillment_status text,queued_at timestamptz);
 create table public.ks_payment_receipts(checkout_session_id text primary key,payment_intent_id text,user_id uuid,livemode boolean,tier text,connections int,duration_days int,amount_cents int,currency text,activated boolean,expires_at timestamptz,recorded_at timestamptz);
 create table public.ks_setup_purchase_intents(checkout_session_id text primary key,user_id uuid,kind text,new_service_attested boolean,source text,captured_at timestamptz);
 create table public.ks_live_provisioning_attempts(checkout_session_id text,payment_intent_id text);`);
 sql(readFileSync(new URL('./fixtures/ks-auto-execution-gateway-candidate.sql',import.meta.url),'utf8'));
 let n=0;
 const check=async(name,fn)=>{await fn();n++;console.log('PASS '+name);};
 const invoke="set session authorization ks_auto_order_worker; select ks_auto_execution_gateway.claim_next();";
 const claim=()=>JSON.parse(sql(invoke));
 const enable=()=>sql("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()+interval '10 minutes';");
 const seed=(id,live=true,kind='new_service',amount=2000)=>sql(`insert into public.ks_setup_order_queue values('cs_live_${id}','pi_${id}','11111111-1111-4111-8111-111111111111',${live},'bronze',1,30,${amount},'usd','awaiting_activation',now()); insert into public.ks_payment_receipts select checkout_session_id,payment_intent_id,user_id,livemode,tier,connections,duration_days,amount_cents,currency,false,null,now() from public.ks_setup_order_queue where checkout_session_id='cs_live_${id}'; insert into public.ks_setup_purchase_intents values('cs_live_${id}','11111111-1111-4111-8111-111111111111','${kind}',true,'authenticated_checkout',now()-interval '1 minute');`);
 await check('automatic worker NOLOGIN and no elevated privileges',()=>{assert.equal(sql("select (not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb)::text from pg_roles where rolname='ks_auto_order_worker';"),'true');});
 await check('only dedicated worker has gateway execution grant',()=>{assert.equal(sql("select (has_function_privilege('ks_auto_order_worker','ks_auto_execution_gateway.claim_next()','execute') and not has_function_privilege('anon','ks_auto_execution_gateway.claim_next()','execute') and not has_function_privilege('authenticated','ks_auto_execution_gateway.claim_next()','execute') and not has_function_privilege('service_role','ks_auto_execution_gateway.claim_next()','execute'))::text;"),'true');});
 await check('worker has no direct private table privileges',()=>{assert.throws(()=>sql("set session authorization ks_auto_order_worker; select * from ks_auto_execution_gateway.claims;"));assert.throws(()=>sql("set session authorization ks_auto_order_worker; update ks_auto_execution_gateway.control set enabled=true;"));});
 await check('human or generic service identity cannot invoke gateway',()=>{assert.throws(()=>sql("select ks_auto_execution_gateway.claim_next();"));assert.throws(()=>sql("set session authorization service_role; select ks_auto_execution_gateway.claim_next();"));});
 await check('default lock before queue access',()=>{seed('Valid');assert.equal(claim().state,'locked');});
 await check('expired authorization window denies claims',()=>{sql("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()-interval '1 second';");assert.equal(claim().state,'locked');});
 await check('ineligible and already reserved orders excluded',()=>{seed('Sandbox',false);seed('Renewal',true,'renewal');seed('Price',true,'new_service',1999);seed('Mismatch');sql("update public.ks_payment_receipts set amount_cents=1999 where checkout_session_id='cs_live_Mismatch';");seed('Existing');sql("insert into public.ks_live_provisioning_attempts values('cs_live_Existing','pi_Existing');");enable();const result=claim();assert.equal(result.state,'claimed_no_dispatch');assert.equal(result.sessionId,'cs_live_Valid');assert.equal(result.mayDispatch,false);assert.equal(claim().state,'no_order');});
 await check('parallel claim only once and no automatic reclaim',async()=>{seed('Race');const results=await Promise.all([query(invoke),query(invoke)]);assert.deepEqual(results.map(x=>JSON.parse(x).state).sort(),['claimed_no_dispatch','no_order']);assert.equal(claim().state,'no_order');});
 await check('relock protects pending queue',()=>{seed('Locked');sql("update ks_auto_execution_gateway.control set enabled=false;");assert.equal(claim().state,'locked');assert.equal(sql("select count(*) from ks_auto_execution_gateway.claims;"),'2');});
 console.log('PASS '+n+' dedicated worker gateway checks; no production identity or dispatch enabled.');
}
