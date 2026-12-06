// Candidate only: exact claim-bound database policy + independently verified payment
// and provider review. Never an approval token or dispatch authorization.
import {getRetailPrice} from '../../_shared/ks-retail-pricing.js';
const months={bronze:1,silver:3,gold:6,platinum:12};
const units=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,12})$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export function evaluateMultiPackageApproval({policyRecord:d,payment:s,review:r,now=Date.now()}={}){
 const deny=reason=>({eligibleForReservation:false,mayDispatch:false,reason});
 const p=d?.policy,b=d?.budget;
 if(p?.enabled!==true||!uuid(d.sponsorId)||!uuid(d.revision)||!Number.isFinite(now)||!Number.isFinite(d.validUntil)||d.validUntil<=now)return deny('policy_unavailable');
 if(!s||!Object.hasOwn(months,s.tier)||!Number.isInteger(s.connections)||s.connections<1||s.connections>5||s.amountCents!==getRetailPrice(months[s.tier],s.connections)?.totalCents||s.livemode!==true||s.settlementVerified!==true||s.refunded!==false||s.disputed!==false||s.receiptRecorded!==true||s.orderState!=='awaiting_activation'||s.purchaseKind!=='new_service'||s.currency!=='usd'||!uuid(s.ownerId)||!/^cs_live_[A-Za-z0-9]+$/.test(s.sessionId||'')||!/^pi_[A-Za-z0-9]+$/.test(s.paymentIntentId||''))return deny('payment_ineligible');
 if(r?.state!=='eligible_for_review'||r.readOnly!==true||r.mayDispatch!==false||r.approvalIssued!==false||r.sessionId!==s.sessionId||r.ownerId!==s.ownerId||r.paymentIntentId!==s.paymentIntentId||r.tier!==s.tier||r.connections!==s.connections||r.amountCents!==s.amountCents||r.packageMonths!==months[s.tier]||!units(r.creditCostUnits)||!units(r.availableCreditUnits)||!(/^[1-9][0-9]{0,14}$/).test(r.packageId||'')||!(/^[a-f0-9]{64}$/).test(r.packageFingerprint||''))return deny('review_ineligible');
 if(d.packageId!==r.packageId||d.packageFingerprint!==r.packageFingerprint||d.packageCostUnits!==r.creditCostUnits||d.tier!==r.tier||d.connections!==r.connections||d.months!==r.packageMonths||d.priceCents!==r.amountCents)return deny('package_not_authorized');
 if(!units(p.maxOrderUnits)||!units(p.maxDailyUnits)||!units(p.minimumReserveUnits)||!count(p.maxDailyOrders)||p.maxDailyOrders===0)return deny('invalid_policy');
 const cost=BigInt(r.creditCostUnits);
 if(cost===0n||cost>BigInt(p.maxOrderUnits))return deny('order_cost_exceeds_limit');
 if(BigInt(r.availableCreditUnits)<cost+BigInt(p.minimumReserveUnits))return deny('insufficient_reserve');
 if(b?.includesUncertain!==true||!units(b.reservedAndSpentUnits)||!count(b.reservedAndSpentOrders))return deny('budget_unavailable');
 if(BigInt(b.reservedAndSpentUnits)+cost>BigInt(p.maxDailyUnits)||b.reservedAndSpentOrders>=p.maxDailyOrders)return deny('daily_budget_exceeded');
 return {eligibleForReservation:true,mayDispatch:false,reason:'atomic_reservation_required'};
}
