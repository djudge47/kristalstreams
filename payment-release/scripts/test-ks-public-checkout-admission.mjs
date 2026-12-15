import assert from 'node:assert/strict';
import {createPublicCheckoutAdmission,publicCheckoutEnabled} from '../_server/ks-public-checkout-admission.js';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
const env={VERCEL_ENV:'production',KS_LIVE_PILOT_RELEASE_MODE:'automatic',KS_LIVE_WORKER_ENABLED:'true',
 KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',
 KS_LIVE_PAYMENTS_ENABLED:'false',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_RUNTIME_ENABLED:'true',
 KS_LIVE_OPERATOR_ROUTE_ENABLED:'false',KS_LIVE_CUSTOMER_ADMISSION_ENABLED:'true',
 KS_PUBLIC_CATALOG_POLICY_ENABLED:'true',KS_PUBLIC_CHECKOUT_ENABLED:'true',KS_PUBLIC_CATALOG_DAILY_UNITS:'47000000',VITE_KS_PUBLIC_CATALOG_UI:'1'};
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const packages=Object.entries(retailPlans).flatMap(([tier,p])=>Array.from({length:5},(_,j)=>({
 id:String(p.months*10+j+1),name:p.months+' Months + '+(j+1)+' Connections',maxConnections:j+1,paid:{count:p.months,unit:'months',credits:costs[tier][j]},trial:null,bouquets:[13,14],issues:[]
})));
const now=Date.now();
function fixture(options={}){
 let reads=0,calls=[];
 const adapter=createPublicCheckoutAdmission({env:options.env??env,now:()=>now,stripe:{checkout:{sessions:{retrieve(){throw Error('unexpected Stripe read');}}}},admin:{async rpc(name,args){if(name==='ks_public_checkout_recovery_candidates')return {data:{released:null,candidates:[]}};calls.push({name,args});return {data:{fixture:true}};}},
   providerFactory:async()=>({async snapshot(){reads++;return {checkedAt:options.checkedAt??now,account:{id:'123',credits:options.credits??100},packages:options.packages??packages};},create(){throw Error('provider write forbidden');}})});
 const args={p_user_id:'11111111-1111-4111-8111-111111111111',p_request_id:'22222222-2222-4222-8222-222222222222',p_tier:'bronze',p_connections:1,p_kind:'new_service',p_origin:'https://kristalstream.com',p_email:'fixture@example.invalid'};
 return {adapter,args,calls,reads:()=>reads};
}
let n=0;
async function check(name,fn){await fn();n++;console.log('PASS '+name);}
for(const [tier,p] of Object.entries(retailPlans))for(let c=1;c<=5;c++)await check(tier+' '+c+' trusted quote and exact RPC mapping',async()=>{
 const f=fixture();await f.adapter.rpc('ks_reserve_live_checkout_request',{...f.args,p_tier:tier,p_connections:c});
 assert.equal(f.reads(),1);assert.equal(f.calls.length,1);const x=f.calls[0];
 assert.equal(x.name,'ks_reserve_public_new_checkout');assert.equal(x.args.p_package,String(p.months*10+c));assert.equal(x.args.p_cost,String(costs[tier][c-1]*1000000));assert.equal(x.args.p_reseller,'123');assert.equal(x.args.p_balance,'100000000');assert.match(x.args.p_fingerprint,/^[a-f0-9]{64}$/);
});
for(const patch of [{VITE_KS_PUBLIC_CATALOG_UI:'0'},{VITE_KS_LIVE_PILOT_UI:'1'},{KS_PUBLIC_CATALOG_DAILY_UNITS:'48000000'},{KS_PUBLIC_CATALOG_POLICY_ENABLED:'false'},{KS_PUBLIC_CHECKOUT_ENABLED:'false'},{VERCEL_ENV:'preview'},{KS_LIVE_PILOT_RELEASE_MODE:'receipt'}])await check('invalid production gate '+JSON.stringify(patch),async()=>{const f=fixture({env:{...env,...patch}});assert.equal(publicCheckoutEnabled({...env,...patch}),false);await assert.rejects(()=>f.adapter.rpc('ks_reserve_live_checkout_request',f.args),/locked/);assert.equal(f.reads(),0);assert.equal(f.calls.length,0);});
await check('browser-supplied provider quote rejected',async()=>{const f=fixture();await assert.rejects(()=>f.adapter.rpc('ks_reserve_live_checkout_request',{...f.args,p_balance:9999}),/denied/);assert.equal(f.reads(),0);});
await check('renewals rejected before provider read',async()=>{const f=fixture();await assert.rejects(()=>f.adapter.rpc('ks_reserve_live_checkout_request',{...f.args,p_kind:'renewal'}),/denied/);assert.equal(f.reads(),0);});
await check('stale quote blocks reserve RPC',async()=>{const f=fixture({checkedAt:now-30001});await assert.rejects(()=>f.adapter.rpc('ks_reserve_live_checkout_request',f.args),/fresh_provider_quote_required/);assert.equal(f.calls.length,0);});
await check('largest plan insufficient balance rejected',async()=>{const f=fixture({credits:48});await assert.rejects(()=>f.adapter.rpc('ks_reserve_live_checkout_request',{...f.args,p_tier:'platinum',p_connections:5}),/capacity_unavailable/);assert.equal(f.calls.length,0);});
await check('changed/incomplete package mapping rejected',async()=>{const f=fixture({packages:packages.slice(0,19)});await assert.rejects(()=>f.adapter.rpc('ks_reserve_live_checkout_request',f.args),/exactly one standard package/);assert.equal(f.calls.length,0);});
await check('binding goes only to public bind RPC without repeat quote',async()=>{const f=fixture();await f.adapter.rpc('ks_bind_live_checkout_request',{p_user_id:f.args.p_user_id,p_request_id:f.args.p_request_id,p_session_id:'cs_live_Fixture'});assert.equal(f.reads(),0);assert.equal(f.calls[0].name,'ks_bind_public_new_checkout');});
console.log('PASS '+n+' public checkout server adapter checks. Synthetic provider reads; no network, payments or provider writes.');
