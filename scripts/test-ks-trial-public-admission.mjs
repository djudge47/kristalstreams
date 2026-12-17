// In-memory PGlite only; never opens a network database, provider or email API.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const p='ks_trial_execution_private',g='ks_trial_execution_gateway';
const q=(sql,args=[])=>db.query(sql,args);
const scalar=async(sql,args=[])=>Object.values((await q(sql,args)).rows[0])[0];
const count=async(name)=>Number(await scalar('select count(*) from '+name));
const call=(name,...args)=>scalar('select '+p+'.'+name+'('+args.map((_,i)=>'$'+(i+1)+(typeof args[i]==='object'?'::text::jsonb':'')).join(',')+')',args.map(a=>a!==null&&typeof a==='object'?JSON.stringify(a):a));
const hash=x=>createHash('sha256').update(x).digest('hex');
let passes=0;
const pass=name=>{passes++;console.log('PASS '+name)};
const dir=new URL('./',import.meta.url),fixture=new URL('../db-fixture/',dir);
const read=(url)=>readFile(url,'utf8');
async function user(email,confirmed=true){
 const ownerId=randomUUID(),sessionId=randomUUID(),confirmedAt=new Date(Date.now()-1000).toISOString();
 await q('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[ownerId,email,confirmed?confirmedAt:null]);
 await q('insert into profiles(id,email,full_name) values($1,$2,$3)',[ownerId,email,'Fixture']);
 await q('insert into auth.sessions values($1,$2,now()+interval \'1 hour\')',[sessionId,ownerId]);
 return {ownerId,sessionId,confirmedAt,email,emailHash:hash(email)};
}
const admit=i=>call('public_trial_admit',i);
const reserve=(admission,i)=>call('public_trial_reserve',admission,i);
const makePrior=async(pilot,actor)=>{
 await db.exec('alter table '+p+'.control drop constraint ks_trial_foundation_locked');
 await q('update '+p+".control set enabled=true,email_enabled=true,guard_revision='trial-gateway-v1',pilot_owner=$1,pilot_until=now()+interval '30 minutes',actor=$2,reseller_id='123'",[pilot.ownerId,actor.ownerId]);
 const username='kst_'+randomUUID().replaceAll('-','').slice(0,24),attemptId=randomUUID(),dispatchAt=Date.now();
 const draft={attemptId,ownerId:pilot.ownerId,emailHash:pilot.emailHash,usernameHash:hash(username),resellerId:'123',bouquetIds:[1,3],balanceBefore:'1000000',loginEnvelope:{v:1,iv:'a'.repeat(16),tag:'b'.repeat(22),ciphertext:'c'.repeat(50)},dispatchAt,packageId:'1',connections:1,hours:36,creditCostUnits:'0'};
 assert.equal(await call('claim',draft,pilot),true);
 assert.equal(await call('authorize_dispatch',attemptId,pilot),true);
 const v={lineId:'1001',expiresAt:new Date(dispatchAt+36*3600000).toISOString(),connections:1};
 assert.equal(await call('verified',attemptId,pilot,v),true);
 assert.equal(await call('complete',attemptId,pilot,v,username),true);
 const prep=await call('prepare_email',attemptId,pilot);assert.equal(prep.recipient,pilot.email);
 assert.equal(await call('finish_email',attemptId,pilot,randomUUID()),true);
 await db.exec('update '+p+'.control set pilot_until=statement_timestamp()');
 return attemptId;
};
try{
 // PGlite is an isolated memory DB. Only this synthetic fixture's native
 // database-name guard is replaced; the production migration remains exact.
 const base=await read(new URL('ks-trial-fixture-baseline.sql',fixture));
 await db.exec(base.replace("do $$begin if current_database()<>'ks_trial_fixture' then raise exception 'fixture_database_required';end if;end$$;",""));
 await db.exec("alter table auth.users add column deleted_at timestamptz,add column banned_until timestamptz; create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);");
 const original=(await read(new URL('ks-trial-shared-reseller-guard.sql',fixture))).replace("do $$begin if current_database()<>'ks_trial_fixture' then raise exception 'fixture_database_required';end if;end$$;",'')
 .replaceAll(",'ks_trial_self_service_reseller_slots'","").replace(" or (tg_table_name<>'ks_trial_self_service_reseller_slots' and exists(select 1 from public.ks_trial_self_service_reseller_slots where reseller_id=new.reseller_id))","");
 await db.exec(original); console.log('Synthetic shared guard fixture loaded');
 await db.exec(await read(new URL('ks-trial-production-foundation.sql',dir)));
 await db.exec(await read(new URL('ks-trial-production-gateway.sql',dir)));
 const actor=await user('operator@example.invalid'),pilot=await user('Donald.Test+pilot@gmail.com'.toLowerCase());
 console.log('Synthetic production-shaped gateway loaded'); const prior=await makePrior(pilot,actor); console.log('Synthetic pilot completed');
 await db.exec(await read(new URL('ks-trial-public-admission-foundation.sql',dir)));
 await db.exec(await read(new URL('ks-trial-public-credential-reservation.sql',dir)));
 await db.exec(await read(new URL('ks-trial-public-gateway-candidate.sql',dir)));
 assert.equal(await scalar('select '+p+'.guards_ready()'),true);
 assert.equal((await call('read_login',pilot,prior)).state,'credentials_ready');
 assert.equal(await count(p+'.attempts'),1);assert.equal(await count(p+'.outbox'),1);
 const ordinary=await user('ordinary@example.invalid');
 assert.equal(await admit(ordinary),null);assert.equal(await count(p+'.public_admissions'),0);
 assert.equal((await call('public_inspect',ordinary)).state,'ineligible');
 await assert.rejects(db.exec('update '+p+'.public_control set enabled=true'),/ks_trial_public_foundation_locked/);
 pass('locked additive migration preserves existing pilot login, email, provider record and fences');
 for(const role of ['anon','authenticated','service_role','ks_trial_execution_worker']){
  for(const table of ['public_control','public_admissions'])assert.equal(await scalar('select has_table_privilege($1,$2,\'SELECT,INSERT,UPDATE,DELETE\')',[role,p+'.'+table]),false);
  for(const signature of ['public_trial_admit(jsonb)','public_trial_reserve(uuid,jsonb)','public_trial_budget_used()','public_trial_reserve_credentials(uuid,jsonb,text,text)'])assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,p+'.'+signature]),false);
 }
 assert.equal(await scalar('select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=$1 and c.relname in (\'public_control\',\'public_admissions\') and c.relrowsecurity',[p]),2);
 assert.equal(await scalar('select has_function_privilege(\'ks_trial_execution_worker\',$1,\'EXECUTE\')',[g+'.invoke(text,jsonb,jsonb)']),true);
 for(const role of ['anon','authenticated','service_role','ks_trial_execution_worker']){
  assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,g+'.public_invoke(text,jsonb,jsonb)']),role==='ks_trial_execution_worker');
  assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,g+'.public_readiness()']),role==='ks_trial_execution_worker');
  for(const signature of ['public_claim(jsonb,jsonb,uuid)','public_complete(uuid,jsonb,jsonb,text)','public_authorize_dispatch(uuid,jsonb)','public_read_login(jsonb,uuid)'])assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,p+'.'+signature]),false);
 }
 await assert.rejects(q('select '+g+'.public_invoke($1,$2::jsonb)', ['inspect',JSON.stringify(ordinary)]),/trial_worker_required/);
 pass('restricted worker operation only; direct admission, completion and login remain private');
 const key=e=>call('canonical_trial_mailbox',e);
 assert.equal(await key('D.o.n.a.l.d.Test+alias@googlemail.com'),'donaldtest@gmail.com');
 assert.equal(await key('Donald.Test@gmail.com'),'donaldtest@gmail.com');
 assert.equal(await key('person+one@organization.invalid'),'person+one@organization.invalid');
 assert.equal(await key('bad'),null);assert.equal(await key('...+foo@gmail.com'),null);
 pass('canonical mailbox checks Gmail aliases without rewriting other domains');
 // Disposable fixture only. The real migration cannot enable itself.
 await db.exec('alter table '+p+'.public_control drop constraint ks_trial_public_foundation_locked');
 await q('update '+p+".public_control set enabled=true,email_enabled=true,starts_at=now()-interval '1 hour',ends_at=now()+interval '2 days',actor=$1,reseller_id='123'",[actor.ownerId]);
 assert.equal(await admit(actor),null);
 await db.exec('update '+p+".control set pilot_until=now()+interval '5 minutes'");
 assert.equal(await admit(ordinary),null);
 await db.exec('update '+p+'.control set pilot_until=statement_timestamp()');
 pass('operator and overlapping private pilot cannot enter public admission');
 assert.equal(await admit(await user('d.o.n.a.l.d.t.e.s.t+again@googlemail.com')),null);
 const legacy=await user('historicaltrial@gmail.com');
 await q('insert into ks_trial_requests(user_id,livemode,customer_email,expires_at) values($1,true,$2,now())',[legacy.ownerId,legacy.email]);
 assert.equal(await admit(await user('historical.trial+new@googlemail.com')),null);
 await q("insert into iptv_customers(external_id,username,email) values(1002,'paid_fixture','paidcustomer@gmail.com')");
 assert.equal(await admit(await user('paid.customer+new@gmail.com')),null);
 pass('blocks aliases of completed pilot, legacy trial and CRM customer');
 // Rehearse username reservations using only synthetic identities. Roll back
 // the whole scenario so existing admission-budget tests remain unchanged.
 await db.exec('begin');
 try{
  const usernameKey=name=>hash('ks-streaming-username/v1:'+name.toLowerCase());
  const reserveName=(ticket,i,name)=>call('public_trial_reserve_credentials',ticket,i,usernameKey(name),hash(name));
  const one=await user('choice-one@example.invalid'),two=await user('choice-two@example.invalid'),three=await user('choice-three@example.invalid');
  const t1=await admit(one),t2=await admit(two),t3=await admit(three);assert.ok(t1&&t2&&t3);
  assert.equal(await reserveName(t1,one,'FixtureChosen2026'),true);
  assert.equal(await reserveName(t2,two,'fixturechosen2026'),false);
  assert.equal(await reserveName(t3,three,'PAID_FIXTURE'),false);
  assert.equal(await scalar('select reserved_at is null from '+p+'.public_admissions where admission_id=$1',[t2]),true);
  assert.equal(await scalar('select reserved_at is null from '+p+'.public_admissions where admission_id=$1',[t3]),true);
  assert.equal(Number(await call('public_trial_budget_used')),2);
  assert.equal(await reserveName(t2,two,'FixtureAlternate2026'),true);
  assert.equal(Number(await call('public_trial_budget_used')),3);
  assert.equal(await reserveName(t2,two,'FixtureAnother2026'),false);
  assert.equal(await count(p+'.attempts'),1);
 }finally{await db.exec('rollback')}
 pass('case-insensitive username reservation and CRM collision roll back without consuming an activation');
 // Isolated gateway rehearsal. No provider calls or email sends: recorded
 // provider receipts and acceptance are synthetic, and all writes roll back.
 await db.exec('begin');
 try{
  const usernameKey=name=>hash('ks-streaming-username/v1:'+name.toLowerCase());
  const customer=await user('gateway-customer@example.invalid');
  const other=await user('gateway-other@example.invalid');
  const uncertain=await user('gateway-uncertain@example.invalid');
  const draft=(i,username)=>({attemptId:randomUUID(),ownerId:i.ownerId,emailHash:i.emailHash,usernameHash:hash(username),usernameKey:usernameKey(username),resellerId:'123',bouquetIds:[1,3],balanceBefore:'1000000',loginEnvelope:{v:1,iv:'a'.repeat(16),tag:'b'.repeat(22),ciphertext:'c'.repeat(50)},dispatchAt:Date.now(),packageId:'1',connections:1,hours:36,creditCostUnits:'0'});
  const t=await admit(customer),otherT=await admit(other),unknownT=await admit(uncertain);
  assert.ok(t&&otherT&&unknownT);
  const username='FixtureSelected2026',a=draft(customer,username);
  assert.equal(await call('public_claim',a,other,t),false);
  assert.equal(await call('public_claim',{...a,packageId:'2'},customer,t),false);
  // The shared provider fence forces the entire reservation to roll back.
  await q("insert into ks_preview_reseller_dispatches(reseller_id,attempt_id) values('123',$1)",[randomUUID()]);
  assert.equal(await call('public_claim',a,customer,t),false);
  assert.equal(await scalar('select reserved_at is null from '+p+'.public_admissions where admission_id=$1',[t]),true);
  assert.equal(await count(p+'.attempts'),1);
  await q("delete from ks_preview_reseller_dispatches where reseller_id='123'");
  assert.equal(await call('public_claim',a,customer,t),true);
  assert.equal(await call('public_claim',a,customer,t),false);
  assert.equal(Number(await call('public_trial_budget_used')),2);
  assert.equal(await count('public.ks_trial_self_service_reseller_slots'),1);
  assert.equal(await call('public_attempt_bound',a.attemptId,other),false);
  assert.equal((await call('public_inspect',customer)).attempt.usernameKey,a.usernameKey);
  assert.equal((await call('public_inspect',pilot)).state,'ineligible');
  assert.equal(await call('public_read_login',customer,a.attemptId),null);
  assert.equal(await call('public_claim',draft(other,'fixtureselected2026'),other,otherT),false);
  assert.equal(await scalar('select reserved_at is null from '+p+'.public_admissions where admission_id=$1',[otherT]),true);
  await db.exec('savepoint checkout_test');
  await assert.rejects(q('insert into ks_live_checkout_requests values($1,true,null,$2)',[customer.ownerId,Math.floor(Date.now()/1000)+1800]),/trial_in_progress_checkout_requires_review/);
  await db.exec('rollback to savepoint checkout_test');
  const v={lineId:'1111',expiresAt:new Date(a.dispatchAt+36*3600000).toISOString(),connections:1};
  assert.equal(await call('verified',a.attemptId,customer,v),false);
  assert.equal(await call('public_authorize_dispatch',a.attemptId,other),false);
  assert.equal(await call('public_authorize_dispatch',a.attemptId,customer),true);
  assert.equal(await call('public_authorize_dispatch',a.attemptId,customer),false);
  assert.equal(await call('verified',a.attemptId,customer,v),true);
  assert.equal(await call('public_complete',a.attemptId,customer,v,'fixtureselected2026'),false);
  assert.equal(await call('public_complete',a.attemptId,customer,v,username),true);
  assert.equal(await call('public_complete',a.attemptId,customer,v,username),false);
  assert.equal(await count('public.ks_trial_self_service_reseller_slots'),0);
  assert.equal(await scalar('select username from iptv_customers where external_id=1111'),username);
  assert.equal(await scalar('select subscription_tier from profiles where id=$1',[customer.ownerId]),'demo');
  const newSession=randomUUID();
  await q("insert into auth.sessions values($1,$2,now()+interval '1 hour')",[newSession,customer.ownerId]);
  const returning={...customer,sessionId:newSession};
  assert.equal((await call('public_read_login',returning,a.attemptId)).usernameKey,a.usernameKey);
  assert.equal(await call('public_read_login',other,a.attemptId),null);
  const o=await call('public_prepare_email',a.attemptId,returning);assert.equal(o.recipient,customer.email);
  const receipt=randomUUID();assert.equal(await call('finish_email',a.attemptId,returning,receipt),true);
  assert.equal(await call('public_prepare_email',a.attemptId,returning),null);
  pass('atomic claim, one-use provider permit, exact username, CRM/profile/outbox, owner-only login and confirmation receipt');
  const u=draft(uncertain,'FixtureUncertain2026');
  assert.equal(await call('public_claim',u,uncertain,unknownT),true);
  assert.equal(await call('public_authorize_dispatch',u.attemptId,uncertain),true);
  assert.equal(await call('uncertain',u.attemptId,uncertain),true);
  assert.equal(await call('public_authorize_dispatch',u.attemptId,uncertain),false);
  assert.equal(await call('public_claim',draft(other,'FixtureOther2026'),other,otherT),false);
  await db.exec("update "+p+".public_control set ends_at=now()-interval '1 second'");
  assert.equal((await call('public_read_login',returning,a.attemptId)).state,'credentials_ready');
  assert.equal((await call('read_login',pilot,prior)).state,'credentials_ready');
  assert.equal(await count('public.ks_trial_self_service_reseller_slots'),1);
  assert.equal(await call('public_read_login',uncertain,u.attemptId),null);
  pass('uncertain provider outcome retains reseller and username reservation; closing rollout preserves verified logins');
 }finally{await db.exec('rollback')}
 assert.equal(await admit(await user('unconfirmed@example.invalid',false)),null);
 const denied=await user('banned@example.invalid');
 await q("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[denied.ownerId]);assert.equal(await admit(denied),null);
 const revoked=await user('revoked@example.invalid');
 await q("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[revoked.sessionId]);assert.equal(await admit(revoked),null);
 assert.equal(await admit({...ordinary,sessionId:denied.sessionId}),null);
 const paying=await user('pending-payment@example.invalid');
 await q('insert into ks_live_checkout_requests values($1,true,null,$2)',[paying.ownerId,Math.floor(Date.now()/1000)+1800]);
 assert.equal(await admit(paying),null);
 pass('verified live session and absence of pending payment are required');
 const a=await user('new.person@gmail.com'),alias=await user('newperson+again@googlemail.com');
 const ticket=await admit(a);assert.ok(ticket);
 assert.equal(await admit(a),null);assert.equal(await admit(alias),null);
 assert.equal(await reserve(ticket,alias),false);
 const secondSession=randomUUID();await q("insert into auth.sessions values($1,$2,now()+interval '1 hour')",[secondSession,a.ownerId]);
 assert.equal(await reserve(ticket,{...a,sessionId:secondSession}),false);
 pass('cooldown and exact session binding prevent duplicate admission/replay');
 await q("update "+p+".public_admissions set issued_at=now()-interval '3 minutes' where admission_id=$1",[ticket]);
 assert.equal(await reserve(ticket,a),false);
 pass('unused admission expires after two minutes');
 // Exercise independent rolling admission cap before reserving anything.
 for(let i=0;i<7;i++) assert.ok(await admit(await user('budget-'+i+'@example.invalid')));
 assert.equal(await count(p+'.public_admissions'),8);
 assert.equal(await admit(await user('ninth@example.invalid')),null);
 pass('rolling 24-hour admission budget rejects ninth request before provider lookup');
 await db.exec("update "+p+".public_admissions set issued_at=now()-interval '25 hours'");
 const fresh=await admit(a);assert.ok(fresh);
 const b=await user('second@example.invalid'),c=await user('third@example.invalid');
 const ticketB=await admit(b),ticketC=await admit(c);assert.ok(ticketB);assert.ok(ticketC);
 assert.equal(await reserve(fresh,a),true);assert.equal(await reserve(fresh,a),false);
 assert.equal(await admit(alias),null);
 assert.equal(await reserve(ticketB,b),true);
 // Completed pilot + two reserved public admissions = limit 3.
 assert.equal(Number(await call('public_trial_budget_used')),3);
 assert.equal(await reserve(ticketC,c),false);
 assert.equal(await admit(await user('fourth@example.invalid')),null);
 pass('combined pilot and public rolling limit 3; one-use admission and mailbox reservation');
 await db.exec("update "+p+".public_control set ends_at=now()-interval '1 second'");
 assert.equal(await admit(c),null);assert.equal(await reserve(ticketC,c),false);
 assert.equal((await call('read_login',pilot,prior)).state,'credentials_ready');
 pass('closing public admission preserves existing pilot credential access');
 assert.equal(await count(p+'.attempts'),1);assert.equal(await count(p+'.outbox'),1);
 assert.equal(await count('public.ks_trial_self_service_reseller_slots'),0);
 pass('public admission rehearsal never creates a provider attempt, CRM account or email');
 // Reconstitute the original locked state using disposable fixture records
 // only, then install the exact new named test migration. No live data.
 await db.exec('delete from '+p+'.public_admissions; update '+p+".public_control set enabled=false,email_enabled=false,starts_at=null,ends_at=null,actor=null,reseller_id=null; alter table "+p+".public_control add constraint ks_trial_public_foundation_locked check((not enabled and not email_enabled and starts_at is null and ends_at is null and actor is null and reseller_id is null) is true)");
 await db.exec(await read(new URL('ks-trial-public-named-test-gate.sql',dir)));
 assert.equal(await call('named_test_window_open'),false);
 await assert.rejects(db.exec('update '+p+'.public_control set enabled=true'),/ks_trial_named_test_only/);
 assert.equal(await admit(ordinary),null);
 const selected=await user('isolated-test@example.invalid'),outsider=await user('outsider@example.invalid');
 const emailKey=await call('named_test_email_key',selected.email);
 const configure=async(i,emailKey)=>q('update '+p+".public_control set enabled=true,email_enabled=true,starts_at=now()-interval '1 minute',ends_at=now()+interval '20 minutes',actor=$1,reseller_id='123',test_owner=$2,test_email_key=$3,test_confirmed_at=$4",[actor.ownerId,i.ownerId,emailKey,i.confirmedAt]);
 await configure(selected,emailKey);
 assert.equal(await call('named_test_window_open'),true);
 assert.equal(await admit(outsider),null);
 assert.equal(await admit({...selected,email:outsider.email}),null);
 assert.equal(await admit({...selected,confirmedAt:new Date(Date.now()-600000).toISOString()}),null);
 assert.equal(await admit(actor),null);
 await assert.rejects(db.exec("update "+p+".public_control set ends_at=now()+interval '31 minutes'"),/ks_trial_named_test_only/);
 assert.equal(await call('public_trial_window_open',selected),true);
 assert.equal(await call('public_trial_window_open',outsider),false);
 pass('named test locks out everyone except exact verified identity, with a 30-minute maximum');
 // Invalidated confirmation/session stops the selected identity.
 await q("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[selected.ownerId]);
 assert.equal(await call('named_test_window_open'),false);assert.equal(await admit(selected),null);
 await q("update auth.users set banned_until=null where id=$1",[selected.ownerId]);
 const ticketNamed=await admit(selected);assert.ok(ticketNamed);
 const username='NamedFixture2026',attemptId=randomUUID(),dispatchAt=Date.now(),nameKey=hash('ks-streaming-username/v1:'+username.toLowerCase());
 const d={attemptId,ownerId:selected.ownerId,emailHash:selected.emailHash,usernameHash:hash(username),usernameKey:nameKey,resellerId:'123',bouquetIds:[1,3],balanceBefore:'1000000',loginEnvelope:{v:1,iv:'a'.repeat(16),tag:'b'.repeat(22),ciphertext:'c'.repeat(50)},dispatchAt,packageId:'1',connections:1,hours:36,creditCostUnits:'0'};
 assert.equal(await call('public_claim',d,selected,ticketNamed),true);
 assert.equal(await call('public_authorize_dispatch',attemptId,selected),true);
 const ver={lineId:'1234',expiresAt:new Date(dispatchAt+36*3600000).toISOString(),connections:1};
 assert.equal(await call('verified',attemptId,selected,ver),true);
 assert.equal(await call('public_complete',attemptId,selected,ver,username),true);
 assert.equal(await admit(selected),null);
 assert.equal(await admit(outsider),null);
 await configure(outsider,await call('named_test_email_key',outsider.email));
 assert.equal(await call('named_test_window_open'),false);
 assert.equal(await admit(outsider),null);
 await configure(selected,emailKey);
 await db.exec("update "+p+".public_control set enabled=false");
 assert.equal(await admit(selected),null);assert.equal(await admit(outsider),null);
 assert.equal((await call('public_read_login',selected,attemptId)).state,'credentials_ready');
 assert.equal((await call('read_login',pilot,prior)).state,'credentials_ready');
 assert.equal((await call('public_prepare_email',attemptId,selected)).recipient,selected.email);
 pass('one named activation only; changing owner cannot reopen after a committed reservation; closing preserves login and email');
 for(const role of ['anon','authenticated','service_role','ks_trial_execution_worker'])assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,p+'.named_test_window_open()']),false);
 pass('named test control and helper remain private');
 // Complete the fixture's named notification before moving to the public release.
 assert.equal(await call('finish_email',attemptId,selected,randomUUID()),true);
 await db.exec(await read(new URL('ks-trial-public-capped-rollout.sql',dir)));
 assert.equal(await call('public_capped_window_open'),false);
 assert.equal(await call('named_test_window_open'),false);
 assert.equal(await admit(outsider),null);
 assert.equal((await call('public_read_login',selected,attemptId)).state,'credentials_ready');
 assert.equal((await call('read_login',pilot,prior)).state,'credentials_ready');
 assert.equal(await count(p+'.attempts'),2);assert.equal(await count(p+'.outbox'),2);
 await assert.rejects(db.exec('update '+p+'.public_control set enabled=true'),/ks_trial_public_capped_control/);
 for(const role of ['anon','authenticated','service_role','ks_trial_execution_worker']){
  assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,p+'.guard_public_rollout_transition()']),false);
  assert.equal(await scalar('select has_function_privilege($1,$2,\'EXECUTE\')',[role,p+'.public_capped_window_open()']),false);
  assert.equal(await scalar('select has_table_privilege($1,$2,\'INSERT,UPDATE,DELETE\')',[role,p+'.public_control']),false);
 }
 pass('public release migration remains locked and preserves both prior active logins and accepted email records');
 await assert.rejects(db.exec("update "+p+".public_control set rollout_mode='public_capped',enabled=true,public_accepting=true,starts_at=statement_timestamp(),ends_at=statement_timestamp()+interval '8 days'"),/ks_trial_public_capped_control/);
 await db.exec("update "+p+".public_control set rollout_mode='public_capped',enabled=true,public_accepting=true,starts_at=statement_timestamp(),ends_at=statement_timestamp()+interval '7 days'");
 assert.equal(await call('public_capped_window_open'),true);
 assert.equal(await call('named_test_window_open'),false);
 assert.equal(await call('public_trial_window_open',outsider),true);
 assert.equal(await admit(actor),null);
 assert.equal(await admit(selected),null);
 assert.equal(await admit(pilot),null);
 assert.equal(await admit(await user('public-unconfirmed@example.invalid',false)),null);
 assert.equal((await call('public_inspect',outsider)).state,'eligible');
 await assert.rejects(db.exec("update "+p+".public_control set ends_at=ends_at+interval '1 minute'"),/public_rollout_cannot_restart_or_extend/);
 await assert.rejects(db.exec("update "+p+".public_control set reseller_id='999'"),/public_rollout_identity_immutable/);
 pass('one bounded public cutover admits verified new owners only, rejects operator, prior trials, unverified accounts and date extensions');
 // Disposable synthetic-only time manipulation proves the total rollout cap
 // independently of the rolling daily budget. Never touches a live database.
 await db.exec('begin');
 try{
  await db.exec('alter table '+p+'.public_control disable trigger ks_trial_public_rollout_transition');
  await db.exec("update "+p+".public_control set prepared_at=now()-interval '3 days',starts_at=now()-interval '2 days',ends_at=now()+interval '5 days'");
  await db.exec('alter table '+p+'.public_control enable trigger ks_trial_public_rollout_transition');
  for(let n=0;n<10;n++){
   const synthetic=await user('rollout-cap-'+n+'@example.invalid');
   await q("insert into "+p+".public_admissions(owner_id,mailbox_key,email_hash,confirmed_at,session_id,issued_at,reserved_at) values($1,$2,$3,$4,$5,now()-interval '25 hours',now()-interval '25 hours')",[synthetic.ownerId,hash('cap-mailbox-'+n),synthetic.emailHash,synthetic.confirmedAt,synthetic.sessionId]);
  }
  assert.equal(Number(await call('public_trial_budget_used')),2);
  assert.equal(await admit(outsider),null);
 }finally{await db.exec('rollback')}
 pass('ten total public reservations block further admissions even when the daily trial budget has room');
 await db.exec('begin');
 try{
  await db.exec('alter table '+p+'.public_control disable trigger ks_trial_public_rollout_transition');
  await db.exec("update "+p+".public_control set ends_at=now()+interval '4 minutes'");
  await db.exec('alter table '+p+'.public_control enable trigger ks_trial_public_rollout_transition');
  assert.equal(await call('public_capped_window_open'),true);
  assert.equal(await admit(outsider),null);
 }finally{await db.exec('rollback')}
 pass('new trial requests stop five minutes before the public window expires');
 const ticketPublic=await admit(outsider);assert.ok(ticketPublic);
 const publicUsername='PublicFixture2026',publicAttemptId=randomUUID(),publicDispatchAt=Date.now();
 const pd={attemptId:publicAttemptId,ownerId:outsider.ownerId,emailHash:outsider.emailHash,usernameHash:hash(publicUsername),usernameKey:hash('ks-streaming-username/v1:'+publicUsername.toLowerCase()),resellerId:'123',bouquetIds:[1,3],balanceBefore:'1000000',loginEnvelope:{v:1,iv:'a'.repeat(16),tag:'b'.repeat(22),ciphertext:'c'.repeat(50)},dispatchAt:publicDispatchAt,packageId:'1',connections:1,hours:36,creditCostUnits:'0'};
 assert.equal(await call('public_claim',pd,outsider,ticketPublic),true);
 assert.equal(Number(await call('public_trial_budget_used')),3);
 assert.equal(await admit(ordinary),null);
 await assert.rejects(q('insert into ks_live_checkout_requests values($1,true,null,$2)',[outsider.ownerId,Math.floor(Date.now()/1000)+1800]),/trial_in_progress_checkout_requires_review/);
 await db.exec('update '+p+'.public_control set public_accepting=false');
 assert.equal(await admit(ordinary),null);
 assert.equal(await call('public_capped_window_open'),true);
 assert.equal(await call('public_authorize_dispatch',publicAttemptId,outsider),true);
 const pv={lineId:'4567',expiresAt:new Date(publicDispatchAt+36*3600000).toISOString(),connections:1};
 assert.equal(await call('verified',publicAttemptId,outsider,pv),true);
 assert.equal(await call('public_complete',publicAttemptId,outsider,pv,publicUsername),true);
 const pp=await call('public_prepare_email',publicAttemptId,outsider);assert.equal(pp.recipient,outsider.email);
 assert.equal(await call('finish_email',publicAttemptId,outsider,randomUUID()),true);
 await assert.rejects(db.exec('update '+p+'.public_control set public_accepting=true'),/public_rollout_cannot_restart_or_extend/);
 await db.exec('update '+p+'.public_control set enabled=false');
 assert.equal(await call('public_capped_window_open'),false);
 await assert.rejects(db.exec('update '+p+'.public_control set enabled=true'),/public_rollout_cannot_restart_or_extend/);
 assert.equal((await call('public_read_login',outsider,publicAttemptId)).state,'credentials_ready');
 assert.equal((await call('public_read_login',selected,attemptId)).state,'credentials_ready');
 assert.equal(await count(p+'.attempts'),3);assert.equal(await count(p+'.outbox'),3);
 assert.equal(await count('public.ks_trial_self_service_reseller_slots'),0);
 pass('daily cap includes two tests; paid checkout is fenced during a bound request; admission drain safely completes, sends receipt, and preserves all existing logins');
 console.log('PUBLIC TRIAL ADMISSION FIXTURE PASS '+passes+'/'+passes);
}catch(e){console.error('PUBLIC TRIAL ADMISSION FIXTURE FAILED:',e.message, 'SQLSTATE:',e.code??'none');process.exitCode=1;}finally{await db.close()}

