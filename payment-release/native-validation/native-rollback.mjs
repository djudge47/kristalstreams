import assert from 'node:assert/strict';
import {isolatedPostgres} from './native-db.mjs';
import {prepare} from './public-rehearsal-setup.mjs';
import {baselineDefinitions,assembleLockedRollback} from './assemble-locked-rollback.mjs';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
const uid='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222',revision='33333333-3333-4333-8333-333333333333';
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>Array.from({length:5},(_,j)=>({id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14],issues:[]})));
const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date().toISOString(),packages});
const native=await isolatedPostgres();
const db={query:(...a)=>native.admin.query(...a),exec:s=>native.admin.query(s)};
const q=async(s)=>(await db.query(s)).rows;
const snapshot=async()=>({definitions:await q("select proname,md5(pg_get_functiondef(p.oid)) as md5,proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='ks_auto_execution_gateway' order by proname"),policy:await q("select to_jsonb(p) as policy from ks_auto_execution_gateway.dispatch_policy p"),approvals:await q("select to_jsonb(a) as approval from ks_auto_execution_gateway.package_approval a order by package_id"),schema:await q("select nspacl::text as acl from pg_namespace where nspname='ks_auto_execution_gateway'"),service:await q("select proname,proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname in('ks_find_live_login_reference','ks_read_verified_live_login') order by proname")});
try{
 let before;
 await prepare({db,uid,admin,revision,packages,mapping,beforeInstall:async()=>{
   for(const def of await baselineDefinitions())await db.exec(def);
   await db.exec("revoke all on schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;revoke all on all functions in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker");
   before=await snapshot();
 }});
 assert.equal((await q("select has_schema_privilege('ks_auto_order_worker','ks_auto_execution_gateway','USAGE') as ok"))[0].ok,true);
 // Refuse rollback once any admission control has been enabled.
 await db.exec("update ks_auto_execution_gateway.control set enabled=true");
 await assert.rejects(db.exec(await assembleLockedRollback()),/rollback_refused_active_or_admitted_work/);
 await db.exec("rollback;update ks_auto_execution_gateway.control set enabled=false");
 await db.exec(await assembleLockedRollback());
 assert.deepEqual(await snapshot(),before);
 assert.equal((await q("select to_regclass('ks_auto_execution_gateway.public_checkout_holds') is null as gone"))[0].gone,true);
 console.log('PASS native locked-only rollback restores baseline functions, ACLs, policy and approvals; refuses active controls; no external requests.');
}finally{await native.close();}
