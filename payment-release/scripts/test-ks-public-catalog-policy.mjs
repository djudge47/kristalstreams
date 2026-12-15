import assert from 'node:assert/strict';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
import {evaluateAutomaticApproval,publicCatalogPolicyEnabled} from '../_server/ks-automatic-approval-policy.js';
const costs={bronze:[1,2,3,4,5],silver:[3,5,8,10,12],gold:[6,11,15,19,24],platinum:[12,22,31,38,47]};
const unit=1000000n, units=n=>String(BigInt(n)*unit);
const ownerId='11111111-1111-4111-8111-111111111111',sessionId='cs_live_Fixture',paymentIntentId='pi_Fixture';
let count=0;
function check(label,fn){fn();count++;console.log('PASS '+label);}
function fixture(tier='bronze',connections=1){
 const plan=retailPlans[tier],cost=costs[tier][connections-1];
 const binding={ownerId,sessionId,paymentIntentId,tier,connections,amountCents:plan.prices[connections-1]};
 const packageId=String(plan.months*100+connections),packageFingerprint='a'.repeat(64);
 return {
  // Synthetic test cap; not a production configuration or owner approval.
  policy:{enabled:true,scope:'public_catalog_v1',maxOrderUnits:units(47),maxDailyUnits:units(47),minimumReserveUnits:units(2),maxDailyOrders:3,approvedPackageId:packageId,approvedPackageFingerprint:packageFingerprint,approvedCostUnits:units(cost)},
  payment:{...binding,livemode:true,settlementVerified:true,refunded:false,disputed:false,receiptRecorded:true,orderState:'awaiting_activation',purchaseKind:'new_service',currency:'usd'},
  review:{...binding,state:'eligible_for_review',readOnly:true,mayDispatch:false,approvalIssued:false,packageMonths:plan.months,packageId,packageFingerprint,creditCostUnits:units(cost),availableCreditUnits:units(cost+2)},
  budget:{includesUncertain:true,reservedAndSpentUnits:'0',reservedAndSpentOrders:0}
 };
}
function eligible(x){assert.deepEqual(evaluateAutomaticApproval(x),{eligibleForReservation:true,mayDispatch:false,reason:'atomic_reservation_required'});}
function deny(x,reason){const r=evaluateAutomaticApproval(x);assert.equal(r.eligibleForReservation,false);assert.equal(r.mayDispatch,false);if(reason)assert.equal(r.reason,reason);}
for(const tier of Object.keys(retailPlans))for(let connections=1;connections<=5;connections++){
 const name=tier+' '+connections;
 check(name+' exact package cost and price, review only',()=>eligible(fixture(tier,connections)));
 check(name+' insufficient reserve denied',()=>{const x=fixture(tier,connections);x.review.availableCreditUnits=String(BigInt(x.review.availableCreditUnits)-1n);deny(x,'insufficient_reserve');});
 check(name+' cost tamper denied',()=>{const x=fixture(tier,connections);x.review.creditCostUnits=String(BigInt(x.review.creditCostUnits)+1n);x.policy.approvedCostUnits=x.review.creditCostUnits;deny(x,'public_package_approval_changed');});
 check(name+' price tamper denied',()=>{const x=fixture(tier,connections);x.payment.amountCents++;x.review.amountCents++;deny(x,'payment_ineligible');});
 check(name+' old policy stays Bronze 1 only',()=>{const x=fixture(tier,connections);delete x.policy.scope;x.policy.maxOrderUnits=units(1);x.policy.maxDailyUnits=units(3);if(tier==='bronze'&&connections===1)eligible(x);else deny(x,'payment_ineligible');});
}
function mutate(label,fn,reason){check(label,()=>{const x=fixture('platinum',5);fn(x);deny(x,reason);});}
mutate('unknown scope denied',x=>x.policy.scope='unrecognized','unknown_policy_scope');
mutate('locked policy denied',x=>x.policy.enabled=false,'policy_disabled');
mutate('unapproved package ID denied',x=>x.policy.approvedPackageId='123','public_package_approval_changed');
mutate('unapproved package fingerprint denied',x=>x.policy.approvedPackageFingerprint='b'.repeat(64),'public_package_approval_changed');
mutate('missing package cost approval denied',x=>delete x.policy.approvedCostUnits,'public_package_approval_changed');
mutate('missing package approval denied',x=>delete x.policy.approvedPackageId,'public_package_approval_changed');
mutate('changed term denied',x=>x.review.packageMonths=6,'review_ineligible');
mutate('too-low order cap denied',x=>x.policy.maxOrderUnits=units(46),'order_cost_exceeds_limit');
mutate('too-high order cap denied',x=>x.policy.maxOrderUnits=units(48),'invalid_public_policy');
mutate('low reserve not accepted',x=>x.policy.minimumReserveUnits=units(1),'invalid_public_policy');
mutate('four-order ceiling not accepted',x=>x.policy.maxDailyOrders=4,'invalid_public_policy');
mutate('unsettled payment denied',x=>x.payment.settlementVerified=false,'payment_ineligible');
mutate('test payment denied',x=>x.payment.livemode=false,'payment_ineligible');
mutate('refunded denied',x=>x.payment.refunded=true,'payment_ineligible');
mutate('disputed denied',x=>x.payment.disputed=true,'payment_ineligible');
mutate('receipt missing denied',x=>x.payment.receiptRecorded=false,'payment_ineligible');
mutate('renewal denied',x=>x.payment.purchaseKind='renewal','payment_ineligible');
mutate('order already fulfilled denied',x=>x.payment.orderState='credentials_ready','payment_ineligible');
mutate('owner mismatch denied',x=>x.review.ownerId='22222222-2222-4222-8222-222222222222','review_ineligible');
mutate('budget excludes uncertain attempts denied',x=>x.budget.includesUncertain=false,'budget_unavailable');
mutate('daily cap crossed by one microcredit denied',x=>x.budget.reservedAndSpentUnits='1','daily_budget_exceeded');
mutate('daily order count reached denied',x=>x.budget.reservedAndSpentOrders=3,'daily_budget_exceeded');
mutate('daily cap missing denied',x=>delete x.policy.maxDailyUnits,'invalid_policy');
check('public scope cannot start without separate configured flag and daily cap',()=>{const p=fixture().policy;assert.equal(publicCatalogPolicyEnabled({},p),false);assert.equal(publicCatalogPolicyEnabled({KS_PUBLIC_CATALOG_POLICY_ENABLED:'true'},p),false);assert.equal(publicCatalogPolicyEnabled({KS_PUBLIC_CATALOG_POLICY_ENABLED:'true',KS_PUBLIC_CATALOG_DAILY_UNITS:'3000000'},p),false);assert.equal(publicCatalogPolicyEnabled({KS_PUBLIC_CATALOG_POLICY_ENABLED:'true',KS_PUBLIC_CATALOG_DAILY_UNITS:p.maxDailyUnits},p),true);});
check('existing pilot config remains independent',()=>{assert.equal(publicCatalogPolicyEnabled({},{}),true);assert.equal(publicCatalogPolicyEnabled({KS_PUBLIC_CATALOG_POLICY_ENABLED:'true'},{}),false);});
console.log('PASS '+count+' public catalog policy checks; synthetic data, no provider, database, Stripe or email calls.');
