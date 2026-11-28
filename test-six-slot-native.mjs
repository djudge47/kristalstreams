import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const target='postgresql://postgres:fictional-native-fixture@127.0.0.1:5432/ks_disposable_six_slot_test';
const args=['--no-psqlrc','--quiet','--no-align','--tuples-only','--set=ON_ERROR_STOP=on','--dbname',target];
const run=sql=>spawnSync('psql',[...args,'--command',sql],{encoding:'utf8',timeout:10000});
assert.equal(run('select current_database()').stdout.trim(),'ks_disposable_six_slot_test');
const checks=[];
async function check(name,fn){await fn();checks.push(name);console.log('PASS: '+name);}
async function held(release){
 const child=spawn('psql',args,{stdio:['pipe','pipe','pipe']});let buf='',err='',exit;
 child.stdout.on('data',x=>buf+=x);child.stderr.on('data',x=>err+=x);child.on('exit',c=>exit=c);
 try{
 child.stdin.write("set role ks_slot_fixture_actor; begin; insert into public.ks_setup_review_reseller_slots values('820001'); select 'KS_HELD';\n");
 for(let i=0;i<100&&!buf.includes('KS_HELD');i++){if(exit!==undefined)throw Error(err);await delay(50);}
 assert.ok(buf.includes('KS_HELD'));
 const competing=run("set role ks_slot_fixture_actor; insert into public.ks_crm_live_renewal_reseller_slots values('820001');");
 assert.notEqual(competing.status,0);assert.match(competing.stderr,/reseller_reservation_busy/);
 child.stdin.write(release+"; select 'KS_RELEASED';\n\\q\n");child.stdin.end();
 for(let i=0;i<100&&exit===undefined;i++)await delay(50);
 assert.equal(exit,0,err);assert.ok(buf.includes('KS_RELEASED'));
 const after=run("set role ks_slot_fixture_actor; insert into public.ks_crm_live_renewal_reseller_slots values('820001');");
 if(release==='commit'){assert.notEqual(after.status,0);assert.match(after.stderr,/reseller_reserved_for_other_work/);}else assert.equal(after.status,0,after.stderr);
 }finally{if(exit===undefined)child.kill();run("delete from public.ks_setup_review_reseller_slots where reseller_id='820001';delete from public.ks_crm_live_renewal_reseller_slots where reseller_id='820001';");}
}
await check('independent renewal contender blocked before and after commit',()=>held('commit'));
await check('independent renewal contender blocked before rollback and allowed after rollback',()=>held('rollback'));
await check('repeatable-read reservation rejected',()=>{const r=run("begin isolation level repeatable read;set role ks_slot_fixture_actor;insert into public.ks_paid_renewal_send_reseller_slots values('820002');commit;");assert.notEqual(r.status,0);assert.match(r.stderr,/reseller_reservation_requires_read_committed/);});
await check('invalid alias rejected',()=>{const r=run("set role ks_slot_fixture_actor;insert into public.ks_paid_renewal_send_reseller_slots values('0820002');");assert.notEqual(r.status,0);assert.match(r.stderr,/canonical_reseller_reservation_required/);});
assert.equal(checks.length,4);
