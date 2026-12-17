import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
if(process.env.KS_TRIAL_NATIVE_FIXTURE!=='disposable-local-only')throw Error('local fixture required');
const conf={host:'127.0.0.1',port:55483,user:process.env.KS_TRIAL_FIXTURE_USER,password:process.env.KS_TRIAL_FIXTURE_PASSWORD,database:'postgres'};
const admin=new pg.Client(conf);await admin.connect();await admin.query('create database ks_trial_fixture');await admin.end();
const c=new pg.Client({...conf,database:'ks_trial_fixture'});await c.connect();
let checks=0;
const pass=(v,label)=>{assert.ok(v,label);checks++;console.log('PASS '+label);};
try{
 const {rows:[db]}=await c.query('select inet_server_addr()::text ip');assert.equal(db.ip,'127.0.0.1/32');
 await c.query(await readFile(new URL('../db-fixture/ks-trial-fixture-baseline.sql',import.meta.url),'utf8'));
 const fp=async()=> (await c.query("select md5(string_agg(pg_get_triggerdef(t.oid),E'\\n' order by t.oid)) fp from pg_trigger t join pg_class r on r.oid=t.tgrelid join pg_namespace n on n.oid=r.relnamespace where n.nspname='public' and not t.tgisinternal")).rows[0].fp;
 const before=await fp();
 await c.query(await readFile(new URL('./ks-trial-production-foundation.sql',import.meta.url),'utf8'));
 pass(before===await fp(),'existing public trigger definitions unchanged');
 const {rows:[role]}=await c.query("select * from pg_roles where rolname='ks_trial_execution_worker'");
 pass(!role.rolcanlogin&&!role.rolsuper&&!role.rolcreaterole&&!role.rolcreatedb&&!role.rolbypassrls&&!role.rolinherit&&!role.rolreplication,'worker role restricted and cannot log in');
 const {rows:[ctl]}=await c.query('select * from ks_trial_execution_private.control');
 pass(!ctl.enabled&&!ctl.email_enabled&&ctl.guard_revision===null&&ctl.daily_limit===1,'activation and email disabled by constraint');
 for(const col of ['enabled','email_enabled']){await assert.rejects(c.query('update ks_trial_execution_private.control set '+col+'=true'),/ks_trial_foundation_locked/);pass(true,'owner cannot accidentally enable '+col);}
 const {rows:[rls]}=await c.query("select count(*)::int n from pg_class where oid in ('ks_trial_execution_private.control'::regclass,'ks_trial_execution_private.attempts'::regclass,'ks_trial_execution_private.outbox'::regclass,'public.ks_trial_self_service_reseller_slots'::regclass) and relrowsecurity");
 pass(rls.n===4,'all four tables restricted by RLS');
 for(const role of ['anon','authenticated','service_role','ks_trial_execution_worker']){
  await c.query('set session authorization '+role);
  try{
   for(const tab of ['ks_trial_execution_private.control','ks_trial_execution_private.attempts','ks_trial_execution_private.outbox','public.ks_trial_self_service_reseller_slots']){await assert.rejects(c.query('select * from '+tab),/permission denied/);pass(true,role+' cannot read '+tab);}
   await assert.rejects(c.query('update ks_trial_execution_private.control set enabled=true'),/permission denied/);pass(true,role+' cannot activate');
   if(role==='ks_trial_execution_worker'){const {rows:[r]}=await c.query('select ks_trial_execution_gateway.readiness() result');pass(r.result.state==='foundation_locked'&&!r.result.activationEnabled&&!r.result.emailEnabled&&r.result.controlPresent,'worker readiness only');}
   else{await assert.rejects(c.query('select ks_trial_execution_gateway.readiness()'),/permission denied/);pass(true,role+' cannot call worker gateway');}
  }finally{await c.query('reset session authorization');}
 }
 for(const tab of ['ks_trial_execution_private.attempts','ks_trial_execution_private.outbox','public.ks_trial_self_service_reseller_slots','public.iptv_customers','public.ks_trial_requests']){const {rows:[r]}=await c.query('select count(*)::int n from '+tab);pass(r.n===0,tab+' unchanged and empty');}
 console.log('LOCKED FOUNDATION NATIVE PASS '+checks+'/'+checks);
}finally{await c.end();}
