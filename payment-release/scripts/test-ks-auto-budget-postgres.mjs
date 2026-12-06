// Local disposable PostgreSQL only. No remote database, credentials, ports, or provider.
// Requires Docker Desktop and an already available postgres:15 image (never pulls).
import {spawnSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {testAutomaticFulfillment} from './test-ks-auto-fulfillment-rehearsal.mjs';
import {testAutomaticGateway} from './test-ks-auto-execution-gateway.mjs';
import {testAutomaticDispatch} from './test-ks-auto-dispatch.mjs';
const name='ks-auto-budget-'+randomUUID().slice(0,12);
const run=(args,input)=>{const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:45000});if(r.error||r.status!==0)throw Error((r.stderr||r.error?.message||'Docker command failed').trim());return r.stdout.trim();};
const args=['exec','-i',name,'psql','-h','127.0.0.1','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'];
const sql=s=>run(args,s);
const query=s=>new Promise((resolve,reject)=>{const p=spawn('docker',args,{stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',reject);p.on('close',c=>c===0?resolve(out.trim()):reject(Error(err)));p.stdin.end(s);});
const req=(n,cost=1000000,balance=5000000,eligible=true,session=n,intent=n)=>"select ks_auto_budget_fixture.reserve('"+String(n).padStart(8,'0')+"-0000-4000-8000-000000000000','cs_live_fixture"+session+"','pi_fixture"+intent+"','12345678-1234-4000-8000-123456789abc','fixture','"+'a'.repeat(64)+"',"+cost+","+balance+","+eligible+");";
const expect=(s,w)=>assert.equal(sql(s),w);
let started=false;
try {
 run(['image','inspect','postgres:15']);
 run(['run','--detach','--pull=never','--network','none','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:15']);started=true;
 let ready=false;for(let i=0;i<120;i++){const r=spawnSync('docker',['exec',name,'psql','-h','127.0.0.1','-X','-q','-A','-t','-U','postgres','-d','postgres','-c','select 1'],{encoding:'utf8',timeout:5000});if(r.status===0&&r.stdout.trim()==='1'){ready=true;break;}await new Promise(r=>setTimeout(r,500));}if(!ready)throw Error('Disposable database final TCP server did not start');
 sql(readFileSync(new URL('./fixtures/ks-auto-budget-reservation.sql',import.meta.url),'utf8'));
 sql("insert into ks_auto_budget_fixture.policy values('fixture',false,1000000,2000000,2000000,2);");
 expect(req(1),'policy_locked');
 sql("update ks_auto_budget_fixture.policy set enabled=true;");
 expect(req(1,1000000,5000000,false),'invalid_review');
 expect(req(1,1000001),'order_limit');
 expect(req(1,1000000,2999999),'reserve_limit');
 expect(req(1),'reserved_no_dispatch');
 expect(req(1),'duplicate_requires_review');
 expect(req(2,1000000,5000000,true,1,2),'duplicate_requires_review');
 expect(req(2,1000000,5000000,true,2,1),'duplicate_requires_review');
 // A prior-day unresolved reservation must still consume current capacity.
 sql("update ks_auto_budget_fixture.reservation set state='uncertain',reserved_at=clock_timestamp()-interval '2 days';");
 expect(req(2,1000000,3999999),'reserve_limit');
 expect(req(2),'reserved_no_dispatch');
 expect(req(3),'daily_limit');
 // Rollback must not leave a reservation.
 sql("truncate ks_auto_budget_fixture.reservation;");
 expect("begin; "+req(4)+" rollback;",'reserved_no_dispatch');
 expect("select count(*) from ks_auto_budget_fixture.reservation;",'0');
 // Two independent sessions race for a one-order budget.
 sql("update ks_auto_budget_fixture.policy set max_daily=1000000,max_daily_orders=1;");
 const outcomes=await Promise.all([query("begin; "+req(5)+" select pg_sleep(1); commit;"),query(req(6))]);
 assert.deepEqual(outcomes.map(x=>x.split(/\s+/)[0]).sort(),['daily_limit','reserved_no_dispatch']);
 expect("select count(*) from ks_auto_budget_fixture.reservation;",'1');
 console.log('PASS: PostgreSQL budget reservation, duplicate binding, uncertain carryover, rollback and concurrent admission. No dispatch or external network.');
 await testAutomaticFulfillment(sql);
 await testAutomaticGateway(sql,query);
 await testAutomaticDispatch(sql);
}finally{if(started){const r=spawnSync('docker',['rm','-f','-v',name],{encoding:'utf8',timeout:45000});if(r.status!==0)throw Error('Disposable container cleanup failed: '+name);}}
