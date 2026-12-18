import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
const actor='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const confirmed='2026-01-01T00:00:00.000Z', email='sample@example.invalid',otherEmail='other@example.invalid';
const expires=new Date(Math.floor(Date.now()/1000)*1000+7*86400000).toISOString();
const sha=username=>createHash('sha256').update(username.toLowerCase()).digest('hex');
const val=async(sql,params=[]) => (await db.query(sql,params)).rows[0].value;
const begin=async(username,who=actor,contact=who===actor?email:otherEmail)=>val('select public.ks_existing_link_begin($1,$2,$3,$4,$5) as value',[who,contact,confirmed,username,sha(username)]);
const complete=async(r,username,who=actor,end=expires,connections=1)=>val('select public.ks_existing_link_complete($1,$2,$3,$4,$5,$6,$7,$8) as value',[r.attemptId,who,who===actor?email:otherEmail,confirmed,username,r.lineId,end,connections]);
const role=async which=>{await db.exec('reset role; set role '+which);};
try{
 await db.exec(`
 CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
 CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean);
 CREATE TABLE public.iptv_customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),external_id bigint NOT NULL,username text NOT NULL,email text,account_status text NOT NULL DEFAULT 'active',trial boolean NOT NULL DEFAULT false,connections_allowed integer NOT NULL DEFAULT 1,expiration_at timestamptz,payment_status text,source text NOT NULL);
 CREATE TABLE public.ks_crm_portal_links(customer_id uuid PRIMARY KEY REFERENCES public.iptv_customers(id),user_id uuid NOT NULL REFERENCES auth.users(id),email_at_link text NOT NULL,confirmed_at_link timestamptz NOT NULL,external_id bigint NOT NULL,linked_by uuid NOT NULL REFERENCES auth.users(id),linked_at timestamptz DEFAULT now() NOT NULL);
 `);
 await db.query('insert into auth.users values ($1,$2,$3,false),($4,$5,$3,false)',[actor,email,confirmed,other,otherEmail]);
 for(const [id,user,contact,source,trial] of [[123,'sample_stream',null,'roomba_recovery_verified_20261127',false],[124,'contact_stream',email,'roomba_recovery_verified_20261127',false],[125,'fixture_stream',null,'roomba_preview_paid',false],[126,'trial_stream',null,'roomba_recovery_verified_20261127',true],[127,'second_stream',null,'roomba_recovery_verified_20261127',false]]){
  await db.query('insert into public.iptv_customers(external_id,username,email,source,trial,expiration_at) values($1,$2,$3,$4,$5,$6)',[id,user,contact,source,trial,expires]);
 }
 const before=await val("select jsonb_agg(to_jsonb(t) order by external_id) as value from public.iptv_customers t");
 await db.exec(await readFile('payment-release/sql/ks-existing-customer-link-candidate.sql','utf8'));
 for(const r of ['anon','authenticated']){
   await role(r);await assert.rejects(begin('sample_stream'));await assert.rejects(db.query('select * from ks_existing_link_private.attempts'));
 }
 await role('service_role');
 await assert.rejects(db.query('select * from ks_existing_link_private.attempts'));
 assert.deepEqual(await begin('sample_stream'),{code:'locked'});
 await db.exec('reset role; update ks_existing_link_private.control set enabled=true');
 await role('service_role');
 const first=await begin('sample_stream');assert.equal(first.code,'reserved');assert.equal(first.lineId,'123');
 await db.exec('reset role');assert.equal(Number(await val('select count(*) as value from public.ks_crm_portal_links')),0);
 await role('service_role');
 assert.deepEqual(await complete(first,'sample_stream'),{code:'linked'});
 assert.deepEqual(await complete(first,'sample_stream'),{code:'rejected'});
 assert.deepEqual(await begin('sample_stream',other),{code:'rejected'});
 assert.deepEqual(await begin('contact_stream',other),{code:'rejected'});
 assert.deepEqual(await begin('fixture_stream',other),{code:'rejected'});
 assert.deepEqual(await begin('trial_stream',other),{code:'rejected'});
 const mismatch=await begin('second_stream',other);assert.equal(mismatch.code,'reserved');
 assert.deepEqual(await complete(mismatch,'second_stream',other,expires,2),{code:'rejected'});
 assert.deepEqual(await begin('second_stream',other),{code:'limited'});
 const fail=await begin('second_stream');assert.equal(fail.code,'reserved');
 assert.deepEqual(await val('select public.ks_existing_link_fail($1,$2,$3) as value',[fail.attemptId,actor,'unavailable']),{code:'recorded'});
 assert.deepEqual(await complete(fail,'second_stream'),{code:'rejected'});
 await db.exec('reset role');
 assert.equal(Number(await val('select count(*) as value from public.ks_crm_portal_links')),1);
 assert.equal(await val('select user_id::text as value from public.ks_crm_portal_links'),actor);
 assert.deepEqual(await val("select jsonb_agg(to_jsonb(t) order by external_id) as value from public.iptv_customers t"),before);
 const privateColumns=await val("select jsonb_agg(column_name) as value from information_schema.columns where table_schema='ks_existing_link_private' and table_name='attempts'");
 assert(!privateColumns.some(c=>['password','username','email'].includes(c)));
 console.log('PASS: isolated existing-customer database gating, permissions, successful link, replay, conflict, contact, fixture/trial exclusion, rate limits, reconciliation, and no CRM changes');
}finally{await db.close();}
