import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
if(process.env.KS_TRIAL_NATIVE_FIXTURE!=='disposable-local-only')throw Error('fixture only');
const conf={host:'127.0.0.1',port:55483,user:process.env.KS_TRIAL_FIXTURE_USER,password:process.env.KS_TRIAL_FIXTURE_PASSWORD,database:'postgres'};
const admin=new pg.Client(conf);await admin.connect();await admin.query('create database ks_trial_fixture');await admin.end();
const root=new pg.Client({...conf,database:'ks_trial_fixture'});await root.connect();
const worker=new pg.Client({...conf,database:'ks_trial_fixture'});await worker.connect();
const db=root.query.bind(root);let checks=0;
const pass=(name)=>{checks++;console.log('PASS '+name);};
const p='ks_trial_execution_private',g='ks_trial_execution_gateway';
const fixtures=new URL('../db-fixture/',import.meta.url),scripts=new URL('./',import.meta.url);
const oldTables=[['ks_live_reseller_dispatches','attempt_id'],['ks_preview_reseller_dispatches','attempt_id'],['ks_setup_review_reseller_slots','claim_id'],['ks_crm_renewal_reseller_slots','operation_id'],['ks_crm_live_renewal_reseller_slots','operation_id'],['ks_crm_order_renewal_reseller_slots','operation_id'],['ks_paid_renewal_send_reseller_slots','operation_id']];
const actor=randomUUID();
async function makeUser(){const id=randomUUID(),sessionId=randomUUID(),email=id+'@example.invalid',confirmedAt=new Date(Date.now()-5000).toISOString();await db('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[id,email,confirmedAt]);await db('insert into profiles(id,email,full_name) values($1,$2,$3)',[id,email,'Fixture Owner']);await db('insert into auth.sessions(id,user_id,not_after) values($1,$2,now()+interval \'1 hour\')',[sessionId,id]);return {ownerId:id,sessionId,email,confirmedAt,emailHash:createHash('sha256').update(email).digest('hex')};}
const call=async(op,i,payload={})=>(await worker.query('select '+g+'.invoke($1,$2::jsonb,$3::jsonb) value',[op,i,payload])).rows[0].value;
const n=async(table)=>(await db('select count(*)::int n from '+table)).rows[0].n;
async function activate(i){await db('update '+p+".control set enabled=true,email_enabled=true,guard_revision='trial-gateway-v1',pilot_owner=$1,pilot_until=now()+interval '30 minutes',actor=$2,reseller_id='123'",[i.ownerId,actor]);}
function claim(i){const username='kst_'+randomUUID().replaceAll('-','').slice(0,24);return {username,request:{attemptId:randomUUID(),ownerId:i.ownerId,emailHash:i.emailHash,usernameHash:createHash('sha256').update(username).digest('hex'),resellerId:'123',bouquetIds:[1,3],balanceBefore:'7250000',loginEnvelope:{v:1,iv:'a'.repeat(16),tag:'b'.repeat(22),ciphertext:'c'.repeat(50)},dispatchAt:Date.now(),packageId:'1',connections:1,hours:36,creditCostUnits:'0'}};}
try{
 await db(await readFile(new URL('ks-trial-fixture-baseline.sql',fixtures),'utf8'));
 await db("alter table auth.users add column deleted_at timestamptz,add column banned_until timestamptz;create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);");
 // Install the original seven-table guard from the fixture, without trial references.
 let original=await readFile(new URL('ks-trial-shared-reseller-guard.sql',fixtures),'utf8');
 original=original.replaceAll(",'ks_trial_self_service_reseller_slots'","").replace(" or (tg_table_name<>'ks_trial_self_service_reseller_slots' and exists(select 1 from public.ks_trial_self_service_reseller_slots where reseller_id=new.reseller_id))","");
 await db(original);
 await db(await readFile(new URL('ks-trial-production-foundation.sql',scripts),'utf8'));
 await db(await readFile(new URL('ks-trial-production-gateway.sql',scripts),'utf8'));
 await db('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[actor,'actor@example.invalid']);
 await worker.query('set session authorization ks_trial_execution_worker');
 const ready=(await worker.query('select '+g+'.readiness() v')).rows[0].v;
 assert.deepEqual(ready,{state:'foundation_locked',activationEnabled:false,emailEnabled:false,guardInstalled:true,controlPresent:true});pass('real migration SQL installs twelve fences and locked gateway');
 const u=await makeUser(),other=await makeUser();
 const first=claim(u);assert.equal((await call('inspect',u)).state,'ineligible');assert.equal(await call('claim',u,first.request),false);assert.equal(await n(p+'.attempts'),0);pass('locked foundation forbids live claims');
 // Fixture-only unlock. Never part of the deployed migration.
 await db('alter table '+p+'.control drop constraint ks_trial_foundation_locked');
 await activate(u);
 assert.equal((await call('inspect',other)).state,'ineligible');assert.equal(await call('claim',other,claim(other).request),false);pass('one pilot identity only');
 assert.equal((await call('inspect',{...u,sessionId:other.sessionId})).state,'ineligible');await db('update auth.sessions set not_after=now()-interval \'1 second\' where id=$1',[u.sessionId]);assert.equal((await call('inspect',u)).state,'ineligible');await db('update auth.sessions set not_after=now()+interval \'1 hour\' where id=$1',[u.sessionId]);pass('session binding and expiration checked');
 await db('update auth.users set banned_until=now()+interval \'1 hour\' where id=$1',[u.ownerId]);assert.equal((await call('inspect',u)).state,'ineligible');await db('update auth.users set banned_until=null where id=$1',[u.ownerId]);pass('banned identity blocked');
 for(const [table,col] of oldTables){await db('insert into '+table+'(reseller_id,'+col+") values('123',$1)",[randomUUID()]);assert.equal(await call('claim',u,claim(u).request),false);await db('delete from '+table);pass(table+' blocks trial');}
 await db("insert into ks_roomba_trial_attempts values('legacy',$1,'123','submitting')",[actor]);assert.equal(await call('claim',u,claim(u).request),false);await db('delete from ks_roomba_trial_attempts');pass('legacy operator trial blocks claim');
 const c=claim(u);const a=c.request.attemptId;assert.equal(await call('claim',u,c.request),true);assert.equal(await call('claim',u,claim(u).request),false);assert.equal(await n(p+'.attempts'),1);assert.equal(await n('public.ks_trial_self_service_reseller_slots'),1);pass('durable dedup and reservation');
 for(const [table,col] of oldTables){await db('set role service_role');try{await assert.rejects(db('insert into '+table+'(reseller_id,'+col+") values('123',$1)",[randomUUID()]),/reseller_reserved_for_other_work/);}finally{await db('reset role');}pass(table+' service role fenced by trial');}
 await assert.rejects(db("insert into ks_roomba_trial_attempts values('legacy',$1,'123','submitting')",[actor]),/reseller_reserved_for_other_work/);pass('legacy operator trial fenced');
 await assert.rejects(db('delete from ks_trial_self_service_reseller_slots'),/trial_reservation_remains_locked/);pass('unresolved slot immutable');
 for(const table of ['ks_checkout_requests','ks_live_checkout_requests']){await assert.rejects(db('insert into '+table+' values($1,true,null,$2)',[u.ownerId,Math.floor(Date.now()/1000)+100]),/trial_in_progress_checkout_requires_review/);await db('insert into '+table+' values($1,true,null,$2)',[other.ownerId,Math.floor(Date.now()/1000)+100]);pass('only pilot checkout fenced: '+table);}
 const verification={lineId:'1001',expiresAt:new Date(c.request.dispatchAt+36*3600000).toISOString(),connections:1};
 assert.equal(await call('verified',u,{attemptId:a,verification}),false);assert.equal(await call('dispatch_ok',u,{attemptId:a}),true);assert.equal(await call('authorize_dispatch',u,{attemptId:a}),true);assert.equal(await call('authorize_dispatch',u,{attemptId:a}),false);assert.equal(await call('dispatch_ok',u,{attemptId:a}),false);pass('one-use committed dispatch permit, no verification before permit');
 assert.equal(await call('verified',u,{attemptId:a,verification}),true);
 await db('insert into ks_payment_receipts values($1,true)',[u.ownerId]);assert.equal(await call('complete',u,{attemptId:a,verification,username:c.username}),false);assert.equal(await n('iptv_customers'),0);await db('delete from ks_payment_receipts');pass('late real paid receipt wins; no trial completion');
 await db('alter table '+p+'.outbox add constraint fixture_fail check(false)');await assert.rejects(call('complete',u,{attemptId:a,verification,username:c.username}),/fixture_fail/);assert.equal(await n('iptv_customers'),0);assert.equal(await n('ks_crm_portal_links'),0);assert.equal(await n('ks_trial_self_service_reseller_slots'),1);await db('alter table '+p+'.outbox drop constraint fixture_fail');pass('atomic rollback retains reservation');
 assert.equal(await call('complete',u,{attemptId:a,verification,username:c.username}),true);assert.equal(await n('iptv_customers'),1);assert.equal(await n('ks_crm_portal_links'),1);assert.equal(await n('ks_trial_requests'),1);assert.equal(await n(p+'.outbox'),1);assert.equal(await n('ks_trial_self_service_reseller_slots'),0);assert.equal((await db('select iptv_password from iptv_customers')).rows[0].iptv_password,null);pass('single atomic verified CRM, profile, portal link, trial history, encrypted login and outbox');
 assert.equal((await call('read_login',u,{attemptId:a})).state,'credentials_ready');assert.equal(await call('read_login',other,{attemptId:a}),null);pass('credentials owner-bound');
 const prep=await call('prepare_email',u,{attemptId:a}),again=await call('prepare_email',u,{attemptId:a});assert.equal(prep.recipient,u.email);assert.deepEqual(prep,again);assert.equal(await call('prepare_email',other,{attemptId:a}),null);const messageId=randomUUID();assert.equal(await call('finish_email',u,{attemptId:a,messageId}),true);assert.equal(await call('finish_email',u,{attemptId:a,messageId}),true);assert.equal(await call('prepare_email',u,{attemptId:a}),null);pass('frozen email outbox, deduplicated acceptance');
 assert.equal(await call('claim',u,claim(u).request),false);pass('no second trial');
 await db("update iptv_customers set account_status='disabled'");assert.equal(await call('read_login',u,{attemptId:a}),null);pass('CRM disable revokes login');
 for(const role of ['anon','authenticated','service_role']){await db('set role '+role);try{await assert.rejects(db("select "+g+".invoke('inspect','{}','{}')"),/permission denied/);}finally{await db('reset role');}pass(role+' cannot call gateway');}
 console.log('LIVE GATEWAY NATIVE PASS '+checks+'/'+checks);
}finally{await worker.end();await root.end();}
