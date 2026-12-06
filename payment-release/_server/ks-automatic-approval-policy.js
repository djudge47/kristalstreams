// Isolated policy candidate; never an authorization, approval token issuer, or dispatch path.
// Trusted server snapshots only. Budget and idempotency MUST be checked again in a single
// durable transaction including reserved, dispatched, and uncertain attempts. No production wiring.
// Explicit owner-approved policy values required. Only the existing $20 Bronze pilot is modeled.
export function evaluateAutomaticApproval(input={}) {
  const deny=reason=>({eligibleForReservation:false,mayDispatch:false,reason});
  if(!input||typeof input!=='object'||Array.isArray(input))return deny('invalid_input');
  const {policy:p,payment:s,review:r,budget:b}=input;
  if(p?.enabled!==true)return deny('policy_disabled');
  const units=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,12})$/.test(x);
  const count=x=>Number.isSafeInteger(x)&&x>=0;
  if(!units(p.maxOrderUnits)||!units(p.maxDailyUnits)||!units(p.minimumReserveUnits)||BigInt(p.maxOrderUnits)===0n||BigInt(p.maxDailyUnits)===0n||!count(p.maxDailyOrders)||p.maxDailyOrders===0)return deny('invalid_policy');
  const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
  if(s?.livemode!==true||s?.settlementVerified!==true||s?.refunded!==false||s?.disputed!==false||s?.receiptRecorded!==true||s?.orderState!=='awaiting_activation'||s?.purchaseKind!=='new_service'||s?.tier!=='bronze'||s?.connections!==1||s?.amountCents!==2000||s?.currency!=='usd'||!uuid(s.ownerId)||!/^cs_live_[A-Za-z0-9]+$/.test(s.sessionId||'')||!/^pi_[A-Za-z0-9]+$/.test(s.paymentIntentId||''))return deny('payment_ineligible');
  if(r?.state!=='eligible_for_review'||r?.readOnly!==true||r?.mayDispatch!==false||r?.approvalIssued!==false||r?.ownerId!==s.ownerId||r?.sessionId!==s.sessionId||r?.paymentIntentId!==s.paymentIntentId||r?.tier!==s.tier||r?.connections!==s.connections||r?.amountCents!==s.amountCents||r?.packageMonths!==1||!/^[a-f0-9]{64}$/.test(r?.packageFingerprint||'')||!units(r?.creditCostUnits)||!units(r?.availableCreditUnits))return deny('review_ineligible');
  const cost=BigInt(r.creditCostUnits),balance=BigInt(r.availableCreditUnits);
  if(cost===0n||cost>BigInt(p.maxOrderUnits))return deny('order_cost_exceeds_limit');
  if(balance<cost+BigInt(p.minimumReserveUnits))return deny('insufficient_reserve');
  if(b?.includesUncertain!==true||!units(b?.reservedAndSpentUnits)||!count(b?.reservedAndSpentOrders))return deny('budget_unavailable');
  if(BigInt(b.reservedAndSpentUnits)+cost>BigInt(p.maxDailyUnits)||b.reservedAndSpentOrders>=p.maxDailyOrders)return deny('daily_budget_exceeded');
  return {eligibleForReservation:true,mayDispatch:false,reason:'atomic_reservation_required'};
}
