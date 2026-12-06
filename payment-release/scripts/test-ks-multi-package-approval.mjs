import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {evaluateMultiPackageApproval as evaluate} from '../_server/ks-multi-package-approval-candidate.js';
const catalog=JSON.parse(await readFile(new URL('../catalog/ks-verified-roomba-catalog-20261206.json',import.meta.url),'utf8'));
const now=Date.now(),ownerId='11111111-1111-4111-8111-111111111111',sessionId='cs_live_Fixture',paymentIntentId='pi_Fixture';
let n=0;
function check(x,reason){const v=evaluate(x);assert.equal(v.reason,reason);assert.equal(v.eligibleForReservation,reason==='atomic_reservation_required');assert.equal(v.mayDispatch,false);n++;}
for(const p of catalog.packages){
 const payment={ownerId,sessionId,paymentIntentId,tier:p.tier,connections:p.connections,amountCents:p.priceCents,livemode:true,settlementVerified:true,refunded:false,disputed:false,receiptRecorded:true,orderState:'awaiting_activation',purchaseKind:'new_service',currency:'usd'};
 const review={ownerId,sessionId,paymentIntentId,tier:p.tier,connections:p.connections,amountCents:p.priceCents,packageMonths:p.months,packageId:p.packageId,packageFingerprint:p.fingerprint,creditCostUnits:p.costUnits,availableCreditUnits:'50000000',state:'eligible_for_review',readOnly:true,mayDispatch:false,approvalIssued:false};
 const policyRecord={sponsorId:ownerId,revision:ownerId,validUntil:now+60000,packageId:p.packageId,packageFingerprint:p.fingerprint,packageCostUnits:p.costUnits,tier:p.tier,connections:p.connections,months:p.months,priceCents:p.priceCents,policy:{enabled:true,maxOrderUnits:'47000000',maxDailyUnits:'50000000',minimumReserveUnits:'2000000',maxDailyOrders:3},budget:{includesUncertain:true,reservedAndSpentUnits:'0',reservedAndSpentOrders:0}};
 const x={payment,review,policyRecord,now};
 check(x,'atomic_reservation_required');
 check({...x,policyRecord:null},'policy_unavailable');
 check({...x,payment:{...payment,refunded:true}},'payment_ineligible');
 check({...x,payment:{...payment,amountCents:p.priceCents+1}},'payment_ineligible');
 check({...x,review:{...review,packageFingerprint:'a'.repeat(64)}},'package_not_authorized');
 check({...x,review:{...review,creditCostUnits:String(BigInt(p.costUnits)+1n)}},'package_not_authorized');
 check({...x,review:{...review,availableCreditUnits:String(BigInt(p.costUnits)+1999999n)}},'insufficient_reserve');
 check({...x,policyRecord:{...policyRecord,budget:{...policyRecord.budget,reservedAndSpentOrders:3}}},'daily_budget_exceeded');
 check({...x,policyRecord:{...policyRecord,budget:{...policyRecord.budget,reservedAndSpentUnits:String(50000001n-BigInt(p.costUnits))}}},'daily_budget_exceeded');
 check({...x,policyRecord:{...policyRecord,policy:{...policyRecord.policy,maxOrderUnits:'1000000'}}},p.costUnits==='1000000'?'atomic_reservation_required':'order_cost_exceeds_limit');
 check({...x,policyRecord:{...policyRecord,validUntil:now}},'policy_unavailable');
}
console.log('PASS '+n+' multi-package worker approval fixture checks; synthetic policies only; no payment or provider writes');
