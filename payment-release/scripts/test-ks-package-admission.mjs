import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {evaluatePackageAdmission as evaluate} from '../_server/ks-package-admission-candidate.js';
const catalog=JSON.parse(await readFile(new URL('../catalog/ks-verified-roomba-catalog-20261206.json',import.meta.url),'utf8'));
const now=Date.now(),resellerId='123',snapshot={resellerId,checkedAt:now,balanceUnits:'9000000'};
const policy={enabled:true,resellerId,validUntil:now+7200000,maxDailyUnits:'3000000',minimumReserveUnits:'2000000',maxDailyOrders:3,packages:[{...catalog.packages[0],enabled:true}]};
const budget={includesUncertain:true,reservedAndSpentUnits:'0',pendingCreditUnits:'0',reservedAndSpentOrders:0,pendingOrders:0};
function input(p,overrides={}){return {order:{tier:p.tier,connections:p.connections,amountCents:p.priceCents,kind:'new_service',currency:'usd'},catalog,livePackage:p,policy,budget,snapshot,now,...overrides};}
let n=0;
function check(p,expected,overrides){const r=evaluate(input(p,overrides));assert.equal(r.reason,expected);assert.equal(r.eligible,expected==='atomic_checkout_reservation_required');assert.equal(r.mayCheckout,false);assert.equal(r.mayDispatch,false);n++;}
for(const p of catalog.packages){
 check(p,p===catalog.packages[0]?'atomic_checkout_reservation_required':'package_not_authorized');
 // Synthetic approval and ample synthetic balance exercise every plan, not real authorization.
 const fixturePolicy={...policy,maxDailyUnits:'50000000',packages:[{...p,enabled:true}]};
 check(p,'atomic_checkout_reservation_required',{policy:fixturePolicy,snapshot:{...snapshot,balanceUnits:'50000000'}});
 const balance=BigInt(p.costUnits)+2000000n-1n;
 check(p,'insufficient_reserve',{policy:fixturePolicy,snapshot:{...snapshot,balanceUnits:String(balance)}});
 check(p,'provider_package_changed',{livePackage:{...p,costUnits:'99999999'}});
}
const p=catalog.packages[0];
check(p,'daily_capacity_unavailable',{budget:{...budget,pendingCreditUnits:'3000000'}});
check(p,'daily_capacity_unavailable',{budget:{...budget,reservedAndSpentOrders:3}});
check(p,'budget_unavailable',{budget:{...budget,includesUncertain:false}});
check(p,'provider_snapshot_unavailable',{snapshot:{...snapshot,checkedAt:now-30001}});
check(p,'provider_snapshot_unavailable',{snapshot:{...snapshot,checkedAt:now+1}});
check(p,'policy_unavailable',{policy:{...policy,enabled:false}});
check(p,'policy_unavailable',{policy:{...policy,validUntil:now+5400000}});
check(p,'policy_unavailable',{policy:{...policy,resellerId:'999'}});
check(p,'package_not_authorized',{policy:{...policy,packages:[{...p,enabled:true,fingerprint:'a'.repeat(64)}]}});
check(p,'package_not_authorized',{policy:{...policy,packages:[{...p,enabled:true},{...p,enabled:true}]}});
check(p,'price_changed',{order:{...input(p).order,amountCents:1}});
check(p,'invalid_order',{order:{...input(p).order,kind:'renewal'}});
check(p,'catalog_invalid',{catalog:{...catalog,authorizesDispatch:true}});
console.log('PASS '+n+' package-admission fixture checks; all 20 plans tested; no checkout, payment or provider writes');
