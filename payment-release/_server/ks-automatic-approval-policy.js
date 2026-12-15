// Isolated policy candidate; never an authorization, approval token issuer, or dispatch path.
// Trusted server snapshots only. Budget and idempotency MUST be checked again in a single
// durable transaction including reserved, dispatched, and uncertain attempts.
// The existing Bronze pilot remains the default. The public catalog requires a new
// explicit, package-bound standing policy from the private database gateway.
// Saved approved provider credit costs, in microcredits; fresh review must match exactly.
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
const publicCosts=Object.freeze({
  bronze:Object.freeze([1,2,3,4,5]),
  silver:Object.freeze([3,5,8,10,12]),
  gold:Object.freeze([6,11,15,19,24]),
  platinum:Object.freeze([12,22,31,38,47])
});
const unit=1000000n;
const publicScope='public_catalog_v1';
// Preserve the original pilot path. Public scope needs matching explicit
// configuration and private, sponsor-bound database approval; no amount default.
export function publicCatalogPolicyEnabled(env={},policy){
  if(policy?.scope!==publicScope)return env.KS_PUBLIC_CATALOG_POLICY_ENABLED!=='true';
  return env.KS_PUBLIC_CATALOG_POLICY_ENABLED==='true'&&
    typeof env.KS_PUBLIC_CATALOG_DAILY_UNITS==='string'&&
    /^[1-9][0-9]{0,12}$/.test(env.KS_PUBLIC_CATALOG_DAILY_UNITS)&&
    env.KS_PUBLIC_CATALOG_DAILY_UNITS==='47000000'&&policy.maxDailyUnits===env.KS_PUBLIC_CATALOG_DAILY_UNITS;
}
export function evaluateAutomaticApproval(input={}) {
  const deny=reason=>({eligibleForReservation:false,mayDispatch:false,reason});
  if(!input||typeof input!=='object'||Array.isArray(input))return deny('invalid_input');
  const {policy:p,payment:s,review:r,budget:b}=input;
  if(p?.enabled!==true)return deny('policy_disabled');
  const units=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,12})$/.test(x);
  const count=x=>Number.isSafeInteger(x)&&x>=0;
  if(!units(p.maxOrderUnits)||!units(p.maxDailyUnits)||!units(p.minimumReserveUnits)||BigInt(p.maxOrderUnits)===0n||BigInt(p.maxDailyUnits)===0n||!count(p.maxDailyOrders)||p.maxDailyOrders===0)return deny('invalid_policy');
  const scope=p.scope;
  const publicCatalog=scope===publicScope;
  if(scope!==undefined&&scope!=='designated_bronze_v1'&&!publicCatalog)return deny('unknown_policy_scope');
  // The owner-approved public policy cannot loosen the reserve or order-count ceiling.
  if(publicCatalog&&(BigInt(p.maxOrderUnits)>47n*unit||BigInt(p.maxDailyUnits)!==47n*unit||BigInt(p.minimumReserveUnits)<2n*unit||p.maxDailyOrders>3))return deny('invalid_public_policy');
  const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
  if(s?.livemode!==true||s?.settlementVerified!==true||s?.refunded!==false||s?.disputed!==false||s?.receiptRecorded!==true||s?.orderState!=='awaiting_activation'||s?.purchaseKind!=='new_service'||s?.currency!=='usd'||!uuid(s.ownerId)||!/^cs_live_[A-Za-z0-9]+$/.test(s.sessionId||'')||!/^pi_[A-Za-z0-9]+$/.test(s.paymentIntentId||''))return deny('payment_ineligible');
  if(typeof s.tier!=='string'||!Object.hasOwn(retailPlans,s.tier)||!Number.isInteger(s.connections)||s.connections<1||s.connections>5)return deny('payment_ineligible');
  const plan=retailPlans[s.tier];
  if(s.amountCents!==plan.prices[s.connections-1])return deny('payment_ineligible');
  if(!publicCatalog&&(s.tier!=='bronze'||s.connections!==1||s.amountCents!==2000))return deny('payment_ineligible');
  if(r?.state!=='eligible_for_review'||r?.readOnly!==true||r?.mayDispatch!==false||r?.approvalIssued!==false||r?.ownerId!==s.ownerId||r?.sessionId!==s.sessionId||r?.paymentIntentId!==s.paymentIntentId||r?.tier!==s.tier||r?.connections!==s.connections||r?.amountCents!==s.amountCents||r?.packageMonths!==plan.months||!/^[a-f0-9]{64}$/.test(r?.packageFingerprint||'')||!units(r?.creditCostUnits)||!units(r?.availableCreditUnits))return deny('review_ineligible');
  const cost=BigInt(r.creditCostUnits),balance=BigInt(r.availableCreditUnits);
  if(publicCatalog){
    // Neither the browser nor the payment metadata may choose the provider package.
    // The per-package approval must match this trusted fresh provider review.
    if(typeof p.approvedPackageId!=='string'||!/^[1-9][0-9]{0,14}$/.test(p.approvedPackageId)||p.approvedPackageId!==r.packageId||
       p.approvedPackageFingerprint!==r.packageFingerprint||!units(p.approvedCostUnits)||
       BigInt(p.approvedCostUnits)!==cost||cost!==BigInt(publicCosts[s.tier][s.connections-1])*unit)
      return deny('public_package_approval_changed');
  }
  if(cost===0n||cost>BigInt(p.maxOrderUnits))return deny('order_cost_exceeds_limit');
  if(balance<cost+BigInt(p.minimumReserveUnits))return deny('insufficient_reserve');
  if(b?.includesUncertain!==true||!units(b?.reservedAndSpentUnits)||!count(b?.reservedAndSpentOrders))return deny('budget_unavailable');
  if(BigInt(b.reservedAndSpentUnits)+cost>BigInt(p.maxDailyUnits)||b.reservedAndSpentOrders>=p.maxDailyOrders)return deny('daily_budget_exceeded');
  return {eligibleForReservation:true,mayDispatch:false,reason:'atomic_reservation_required'};
}
