import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {isolatedPostgres} from './native-db.mjs';
import {prepare} from './public-rehearsal-setup.mjs';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
import {paidChoiceOrderDigest} from '../_server/ks-paid-choice-checkout-rehearsal.js';
import {sealPaidCredentialChoice,openPaidCredentialChoice} from '../_server/ks-paid-credential-reservation.js';

const uid=randomUUID(),admin=randomUUID(),revision=randomUUID(),legacy=randomUUID(),racer=randomUUID(),rollbackOwner=randomUUID();
const rid=randomUUID(),legacyRid=randomUUID(),raceRid=randomUUID(),rollbackRid=randomUUID(),sid='cs_live_PaidChoiceFixture',pi='pi_PaidChoiceFixture';
const env={KS_LIVE_LOGIN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),KS_LIVE_LOGIN_KEY_ID:'fixture-native'};
const choice={mode:'custom',displayName:'Fixture Room',username:'FixtureUser26',password:'FixturePassword123'};
const other={...choice,password:'DifferentFixture456'};
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>p.prices.map((_,j)=>({id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14],issues:[]})));
const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date().toISOString(),packages});
const entry=mapping.entries.find(x=>x.tier==='bronze'&&x.connections===1),digest=paidChoiceOrderDigest('bronze',1);
const context=(ownerId,requestId,orderDigest=digest)=>({kind:'new_service',ownerId,requestId,orderDigest});
const envelope=(who,id,value=choice,d=digest)=>sealPaidCredentialChoice(value,context(who,id,d),env);
const email=who=>who===uid?'fixture@example.invalid':`${who}@example.invalid`;
const args=(who,id)=>[who,id,'bronze',1,'new_service','https://kristalstream.com',email(who),'123',entry.provider.id,entry.provider.fingerprint,1000000,100000000,new Date().toISOString()];
const placeholders=n=>Array.from({length:n},(_,i)=>'$'+(i+1)).join(',');
const query=(client,name,values)=>client.query(`select ${name}(${placeholders(values.length)}) as v`,values).then(r=>r.rows[0].v);
const reserve=(c,who,id,e,d=digest)=>query(c,'public.ks_reserve_public_new_checkout_with_choice',[...args(who,id),d,e===null?null:JSON.stringify(e)]);
const old=(c,who,id)=>query(c,'public.ks_reserve_public_new_checkout',args(who,id));
const bind=(c,who,id,session,choiceId,d=digest)=>query(c,'public.ks_bind_public_new_checkout_with_choice',[who,id,session,d,choiceId]);
const read=(c,who,id,session,intent,d=digest)=>query(c,'ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment',[who,id,session,intent,d]);
let passed=0;
async function check(name,fn){await fn();passed++;console.log('PASS '+name);}

const native=await isolatedPostgres();
const db={query:(...x)=>native.admin.query(...x),exec:s=>native.admin.query(s)};
try{
 await prepare({db,uid,admin,revision,packages,mapping});
 // Synthetic auth.uid stub is required only in this empty isolated cluster.
 await db.exec("create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;set ks.paid_choice_disposable_ack='synthetic-paid-choice-native-v1'");
 await db.exec(await readFile(new URL('../sql/ks-paid-choice-native-candidate.sql',import.meta.url),'utf8'));
 for(const who of [legacy,racer,rollbackOwner]){
  await db.query('insert into auth.users(id,email,email_confirmed_at,is_anonymous) values($1,$2,now(),false)',[who,email(who)]);
  await db.query('insert into public.profiles(id,email,full_name) values($1,$2,$3)',[who,email(who),'Synthetic fixture']);
 }
 const baseline=(await db.query('select count(*)::int as n from public.iptv_customers')).rows[0].n;
 await db.exec("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()+interval '4 hours';update ks_auto_execution_gateway.dispatch_policy set scope='public_catalog_v1',enabled=true,public_checkout_enabled=true,max_order_units=47000000,max_daily_units=47000000,min_reserve_units=2000000,max_daily_orders=3");
 const service=await native.connect('authenticator');await service.query('set role service_role');
 const second=await native.connect('authenticator');await second.query("set role service_role;set application_name='ks-choice-native-second'");
 const worker=await native.connect('ks_auto_order_worker');
 async function waitForSecondLock(){for(let i=0;i<80;i++){
  const r=(await db.query("select count(*)::int n from pg_stat_activity where application_name='ks-choice-native-second' and wait_event_type='Lock'")).rows[0];if(r.n===1)return;await delay(50);
 }throw Error('independent concurrent session never reached a lock');}

 await check('SQL digest matches trusted JS catalog for all 20 orders',async()=>{
  for(const [tier,p] of Object.entries(retailPlans))for(let c=1;c<=5;c++)assert.equal(await query(service,'ks_paid_choice_private.order_digest',[tier,c,p.days,p.prices[c-1]]),paidChoiceOrderDigest(tier,c));
 });
 await check('new request without a choice fails, and an invalid digest rolls back the original checkout and hold',async()=>{
  await assert.rejects(()=>reserve(service,rollbackOwner,rollbackRid,null),/paid_choice_new_request_required/);
  const wrong='0'.repeat(64);await assert.rejects(()=>reserve(service,rollbackOwner,rollbackRid,envelope(rollbackOwner,rollbackRid,choice,wrong),wrong),/paid_choice_order_changed/);
  const r=(await db.query('select (select count(*)::int from public.ks_live_checkout_requests where user_id=$1) as requests,(select count(*)::int from ks_auto_execution_gateway.public_checkout_holds where user_id=$1) as holds,(select count(*)::int from ks_paid_choice_private.reservations where owner_id=$1) as choices',[rollbackOwner])).rows[0];assert.deepEqual(r,{requests:0,holds:0,choices:0});
 });
 let first;
 await check('two independent transactions contend and preserve the first immutable choice',async()=>{
  await service.query('begin');first=await reserve(service,uid,rid,envelope(uid,rid));
  const pending=reserve(second,uid,rid,envelope(uid,rid,other));
  try{await waitForSecondLock();await service.query('commit');}catch(e){await service.query('rollback');await pending.catch(()=>{});throw e;}
  const result=await pending;assert.deepEqual(result.reservation,first.reservation);
  assert.deepEqual(openPaidCredentialChoice(result.reservation.envelope,context(uid,rid),env),choice);
  assert.equal(result.request.checkout_session_id,null);
  const resumed=await reserve(service,uid,rid,null);assert.deepEqual(resumed.reservation,first.reservation);
  for(const v of [choice.username,choice.password,choice.displayName])assert.equal(JSON.stringify(result.reservation).includes(v),false);
 });
 await check('legacy existing requests are never retrofitted',async()=>{
  await old(service,legacy,legacyRid);await assert.rejects(()=>reserve(service,legacy,legacyRid,envelope(legacy,legacyRid)),/paid_choice_new_request_required/);
 });
 await check('legacy transaction winning a concurrent race cannot be retrofitted',async()=>{
  await service.query('begin');await old(service,racer,raceRid);
  const pending=reserve(second,racer,raceRid,envelope(racer,raceRid)).then(value=>({value}),error=>({error}));
  try{await waitForSecondLock();await service.query('commit');}catch(e){await service.query('rollback');await pending;throw e;}
  const result=await pending;assert.ok(result.error);assert.match(result.error.message,/paid_choice_legacy_request|public_checkout_hold_required|paid_choice_new_request_required/);
  assert.equal((await db.query('select count(*)::int n from ks_paid_choice_private.reservations where owner_id=$1',[racer])).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from public.ks_live_checkout_requests where user_id=$1',[racer])).rows[0].n,1);
 });
 await check('binding is atomic, repeatable, and cannot be reassigned to another session or choice',async()=>{
  const choiceId=first.reservation.choice_id;
  const b=await bind(service,uid,rid,sid,choiceId);assert.equal(b.reservation.checkout_session_id,sid);assert.equal(b.request.checkout_session_id,sid);assert.equal(b.intent.user_id,uid);
  assert.deepEqual(await bind(service,uid,rid,sid,choiceId),b);
  await assert.rejects(()=>bind(service,uid,rid,'cs_live_OtherFixture',choiceId),/paid_choice_binding_changed/);
  await assert.rejects(()=>bind(service,uid,rid,sid,randomUUID()),/paid_choice_binding_changed/);
  await assert.rejects(()=>service.query('update ks_paid_choice_private.reservations set envelope=$1 where choice_id=$2',[JSON.stringify(envelope(uid,rid,other)),choiceId]),/permission denied/);
  await assert.rejects(()=>service.query('update ks_paid_choice_private.reservations set checkout_session_id=null where choice_id=$1',[choiceId]),/paid_choice_immutable/);
 });
 await check('worker cannot read the encrypted table or release credentials without a matching receipt',async()=>{
  await assert.rejects(()=>worker.query('select * from ks_paid_choice_private.reservations'),/permission denied/);
  await assert.rejects(()=>read(worker,uid,rid,sid,pi),/paid_choice_receipt_required/);
  await assert.rejects(()=>read(service,uid,rid,sid,pi),/permission denied/);
 });
 await check('exact receipt permits only the existing worker to retrieve the same encrypted choice',async()=>{
  await db.query('insert into public.ks_payment_receipts(checkout_session_id,payment_intent_id,user_id,livemode,tier,connections,duration_days,amount_cents,currency) values($1,$2,$3,true,\'bronze\',1,30,2000,\'usd\')',[sid,pi,uid]);
  const r=await read(worker,uid,rid,sid,pi);assert.equal(r.receipt.amount_cents,2000);assert.deepEqual(openPaidCredentialChoice(r.reservation.envelope,context(uid,rid),env),choice);
  for(const a of [[legacy,rid,sid,pi,digest],[uid,legacyRid,sid,pi,digest],[uid,rid,sid,'pi_WrongFixture',digest],[uid,rid,sid,pi,'0'.repeat(64)]])await assert.rejects(()=>read(worker,...a),/paid_choice_receipt_required/);
 });
 await check('public client roles cannot execute checkout functions or access any encrypted reservation',async()=>{
  for(const role of ['anon','authenticated','ks_auto_order_worker']){
   const r=(await db.query("select has_function_privilege($1,'public.ks_reserve_public_new_checkout_with_choice(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz,text,jsonb)','EXECUTE') as reserve,has_function_privilege($1,'public.ks_bind_public_new_checkout_with_choice(uuid,uuid,text,text,uuid)','EXECUTE') as bind,has_table_privilege($1,'ks_paid_choice_private.reservations','SELECT') as read",[role])).rows[0];assert.deepEqual(r,{reserve:false,bind:false,read:false});
  }
  assert.equal((await db.query('select count(*)::int n from public.iptv_customers')).rows[0].n,baseline);
  assert.equal((await db.query('select count(*)::int n from ks_paid_choice_private.reservations')).rows[0].n,1);
 });
 console.log('PASS '+passed+' native paid-choice transaction groups; synthetic records only; no Stripe/XUI calls.');
}finally{await native.close();}
