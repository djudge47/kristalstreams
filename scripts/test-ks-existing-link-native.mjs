import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';

const target = new URL(process.env.KS_NATIVE_PG_URL || '');
assert.equal(process.env.KS_NATIVE_DISPOSABLE_ACK, 'existing-link-fixtures');
assert.equal(target.protocol, 'postgresql:');
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.pathname, '/ks_disposable_existing_link_test');
assert.equal(target.search, '');
assert.equal(target.hash, '');
globalThis.fetch = () => { throw Error('External traffic forbidden in native fixtures'); };

const sessions = [];
const connect = async () => {
  const c = new pg.Client({connectionString:target.href,connectionTimeoutMillis:5000,query_timeout:15000});
  await c.connect(); sessions.push(c);
  await c.query("set statement_timeout='10s'; set lock_timeout='8s'");
  return c;
};
const q = async (c,sql,args=[]) => (await c.query(sql,args)).rows;
const scalar = async (c,sql,args=[]) => (await q(c,sql,args))[0].value;
const role = async (c,r) => c.query('RESET ROLE; SET ROLE '+r);
const [actor,other,third] = ['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
const email = id => ({[actor]:'one@example.invalid',[other]:'two@example.invalid',[third]:'three@example.invalid'})[id];
const confirmed = '2026-01-01T00:00:00.000Z';
const expires = new Date(Math.floor(Date.now()/1000)*1000+7*86400000).toISOString();
const hash = u => createHash('sha256').update(u.toLowerCase()).digest('hex');
const begin = (c,u,id=actor,contact=email(id)) => scalar(c,'select public.ks_existing_link_begin($1,$2,$3,$4,$5) as value',[id,contact,confirmed,u,hash(u)]);
const complete = (c,r,u,id=actor,end=expires,connections=1) => scalar(c,'select public.ks_existing_link_complete($1,$2,$3,$4,$5,$6,$7,$8) as value',[r.attemptId,id,email(id),confirmed,u,r.lineId,end,connections]);
const check = async (name,fn) => {await fn(); console.log('PASS: '+name);};
try {
  const admin=await connect(), a=await connect(), b=await connect();
  assert.equal(await scalar(admin,"select current_database() as value"),'ks_disposable_existing_link_test');
  assert.equal(await scalar(admin,"select current_setting('server_version_num') as value"),'150014');
  assert.equal(Number(await scalar(admin,"select count(*) as value from pg_tables where schemaname='public'")),0);
  assert.equal(Number(await scalar(admin,"select count(*) as value from pg_namespace where nspname in ('auth','ks_existing_link_private')")),0);
  await admin.query(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean);
    CREATE TABLE public.iptv_customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),external_id bigint NOT NULL,username text NOT NULL,email text,account_status text NOT NULL DEFAULT 'active',trial boolean NOT NULL DEFAULT false,connections_allowed integer NOT NULL DEFAULT 1,expiration_at timestamptz,payment_status text,source text NOT NULL);
    CREATE TABLE public.ks_crm_portal_links(customer_id uuid PRIMARY KEY REFERENCES public.iptv_customers(id) ON DELETE RESTRICT,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,email_at_link text NOT NULL,confirmed_at_link timestamptz NOT NULL,external_id bigint NOT NULL,linked_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,linked_at timestamptz DEFAULT now() NOT NULL);
    ALTER TABLE public.iptv_customers ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.ks_crm_portal_links ENABLE ROW LEVEL SECURITY;
  `);
  for(const id of [actor,other,third]) await admin.query('insert into auth.users values ($1,$2,$3,false)',[id,email(id),confirmed]);
  for(const [line,u,contact,source,trial] of [
    [101,'race_stream',null,'roomba_recovery_verified_20261127',false],
    [102,'contact_stream',email(actor),'roomba_recovery_verified_20261127',false],
    [103,'trial_stream',null,'roomba_recovery_verified_20261127',true],
    [104,'fixture_stream',null,'roomba_preview_paid',false],
    [105,'mismatch_stream',null,'roomba_recovery_verified_20261127',false],
    [106,'lock_stream',null,'roomba_recovery_verified_20261127',false],
    [107,'dupe_stream',null,'roomba_recovery_verified_20261127',false],
    [108,'dupe_stream',null,'roomba_recovery_verified_20261127',false],
    [109,'fail_stream',null,'roomba_recovery_verified_20261127',false]]) {
    await admin.query('insert into public.iptv_customers(external_id,username,email,source,trial,expiration_at) values($1,$2,$3,$4,$5,$6)',[line,u,contact,source,trial,expires]);
  }
  const snapshot = () => scalar(admin,'select jsonb_agg(to_jsonb(t) order by external_id) as value from public.iptv_customers t');
  const before=await snapshot();
  await admin.query(await readFile('payment-release/sql/ks-existing-customer-link-candidate.sql','utf8'));
  await check('installation is disabled; anon and authenticated cannot call RPCs or read private tables',async()=>{
    for(const r of ['anon','authenticated']){
      await role(a,r);
      await assert.rejects(begin(a,'race_stream'),{code:'42501'});
      await assert.rejects(q(a,'select * from ks_existing_link_private.attempts'),{code:'42501'});
    }
    await role(a,'service_role');await role(b,'service_role');
    assert.deepEqual(await begin(a,'race_stream'),{code:'locked'});
    await assert.rejects(q(a,'select * from ks_existing_link_private.attempts'),{code:'42501'});
  });
  await admin.query('update ks_existing_link_private.control set enabled=true');
  await check('concurrent owners cannot overwrite each other; second native session waits for lock',async()=>{
    const x=await begin(a,'race_stream',actor),y=await begin(b,'race_stream',other);
    assert.equal(x.code,'reserved');assert.equal(y.code,'reserved');
    const pid=await scalar(b,'select pg_backend_pid() as value');
    await a.query('begin');
    try {
      assert.deepEqual(await complete(a,x,'race_stream',actor),{code:'linked'});
      let done=false;const pending=complete(b,y,'race_stream',other).then(v=>{done=true;return {v};},e=>{done=true;return {e};});
      try {
        let observed=false;
        for(let i=0;i<100&&!done;i++){
          const row=(await q(admin,'select wait_event_type from pg_stat_activity where pid=$1',[pid]))[0];
          if(row?.wait_event_type==='Lock'){observed=true;break;}
          await delay(25);
        }
        assert(observed,'expected independent-session native lock wait');
        await a.query('commit');
        const result=await pending;if(result.e)throw result.e;
        assert.deepEqual(result.v,{code:'rejected'});
      } catch(e) {await a.query('rollback');await pending;throw e;}
    } catch(e) {await a.query('rollback');throw e;}
    assert.equal(await scalar(admin,"select user_id::text as value from public.ks_crm_portal_links where external_id=101"),actor);
    assert.deepEqual(await complete(a,x,'race_stream',actor),{code:'rejected'});
    assert.deepEqual(await begin(b,'race_stream',other),{code:'rejected'});
  });
  await check('contact conflicts, trial, preview, duplicate records and forged email fail closed',async()=>{
    assert.deepEqual(await begin(b,'contact_stream',other),{code:'rejected'});
    assert.deepEqual(await begin(b,'trial_stream',other),{code:'rejected'});
    assert.deepEqual(await begin(b,'fixture_stream',other),{code:'rejected'});
    assert.deepEqual(await begin(a,'dupe_stream',actor),{code:'rejected'});
    assert.deepEqual(await begin(a,'contact_stream',actor,email(other)),{code:'rejected'});
  });
  await check('provider mismatch refuses link; rate limits bound repeat admission',async()=>{
    const r=await begin(a,'mismatch_stream',third);assert.equal(r.code,'reserved');
    assert.deepEqual(await complete(a,r,'mismatch_stream',third,expires,2),{code:'rejected'});
    for(let i=0;i<4;i++) assert.equal((await begin(a,'mismatch_stream',third)).code,'reserved');
    assert.deepEqual(await begin(a,'mismatch_stream',third),{code:'limited'});
  });
  await check('disabled control blocks late completion; rejected or unavailable attempts cannot be replayed',async()=>{
    const r=await begin(a,'lock_stream',actor);assert.equal(r.code,'reserved');
    await admin.query('update ks_existing_link_private.control set enabled=false');
    assert.deepEqual(await complete(a,r,'lock_stream',actor),{code:'locked'});
    assert.deepEqual(await scalar(a,'select public.ks_existing_link_fail($1,$2,$3) as value',[r.attemptId,actor,'unavailable']),{code:'recorded'});
    await admin.query('update ks_existing_link_private.control set enabled=true');
    assert.deepEqual(await complete(a,r,'lock_stream',actor),{code:'rejected'});
  });
  await check('one portal link only; original CRM rows unchanged; no raw password, username or email journal columns',async()=>{
    assert.equal(Number(await scalar(admin,'select count(*) as value from public.ks_crm_portal_links')),1);
    assert.deepEqual(await snapshot(),before);
    const names=await scalar(admin,"select jsonb_agg(column_name) as value from information_schema.columns where table_schema='ks_existing_link_private' and table_name='attempts'");
    assert(!names.some(n=>['password','username','email'].includes(n)));
  });
  console.log('PASS: native PostgreSQL 15.14 automatic link rehearsal, isolated fictional records only');
} finally { await Promise.allSettled(sessions.map(c=>c.end())); }
