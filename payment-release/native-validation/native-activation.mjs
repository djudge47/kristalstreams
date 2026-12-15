import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isolatedPostgres} from './native-db.mjs';
import {prepare} from './public-rehearsal-setup.mjs';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
const uid='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222',revision='33333333-3333-4333-8333-333333333333';
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>Array.from({length:5},(_,j)=>({id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14],issues:[]})));
const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date().toISOString(),packages});
const native=await isolatedPostgres();
const db={query:(...a)=>native.admin.query(...a),exec:s=>native.admin.query(s)};
const q=async(s)=>(await db.query(s)).rows;
const sql=name=>readFile(new URL('../sql/'+name,import.meta.url),'utf8');
try{
 await prepare({db,uid,admin,revision,packages,mapping,beforeInstall:async()=>{await db.exec('delete from ks_auto_execution_gateway.package_approval;alter role ks_auto_order_worker noinherit')}});
 // Substitute only fixture catalog proof; the reviewed production digest is never used as fixture identity.
 const {digest}= (await q("select encode(sha256(convert_to(regexp_replace(jsonb_build_array('123',(select jsonb_agg(jsonb_build_array(tier,connections,package_id,fingerprint,cost_units::text,price_cents) order by tier,connections) from ks_auto_execution_gateway.verified_package_catalog))::text,'\\s+','','g'),'UTF8')),'hex') as digest"))[0];
 const raw=await sql('ks-public-catalog-activation-reviewed.sql');
 const activation=raw.replace(/digest<>'[a-f0-9]{64}'/,"digest<>'"+digest+"'");
 assert.notEqual(activation,raw);
 await assert.rejects(db.exec(raw),/activation_catalog_changed/);
 await db.exec('rollback');
 await db.exec(activation);
 const [p]=await q("select scope,enabled,public_checkout_enabled,max_order_units::text,max_daily_units::text,min_reserve_units::text,max_daily_orders,valid_until>now()+interval '29 days' as finite_window from ks_auto_execution_gateway.dispatch_policy");
 assert.deepEqual(p,{scope:'public_catalog_v1',enabled:true,public_checkout_enabled:true,max_order_units:'47000000',max_daily_units:'47000000',min_reserve_units:'2000000',max_daily_orders:3,finite_window:true});
 assert.equal((await q("select count(*)::int n from ks_auto_execution_gateway.package_approval where enabled"))[0].n,20);
 const [role]=await q("select rolvaliduntil>now()+interval '30 days' as valid from pg_roles where rolname='ks_auto_order_worker'");
 assert.equal(role.valid,true);
 await db.exec(await sql('ks-public-catalog-emergency-admission-lock.sql'));
 assert.deepEqual((await q("select enabled,public_checkout_enabled from ks_auto_execution_gateway.dispatch_policy"))[0],{enabled:true,public_checkout_enabled:false});
 await db.exec(await sql('ks-public-catalog-emergency-dispatch-lock.sql'));
 assert.deepEqual((await q("select enabled,public_checkout_enabled from ks_auto_execution_gateway.dispatch_policy"))[0],{enabled:false,public_checkout_enabled:false});
 assert.equal((await q("select enabled from ks_auto_execution_gateway.control"))[0].enabled,false);
 console.log('PASS native reviewed activation and emergency locks: exact cap, reserve, 20 approvals, 30-day policy, worker validity, mismatched catalog rollback; fixture only.');
}finally{await native.close();}
