// Pure catalog/credit preflight only. Never authorizes checkout, reservations or dispatch.
// All arguments must be obtained from trusted server-side records, not the browser.
import {getRetailPrice} from '../../_shared/ks-retail-pricing.js';
const months={bronze:1,silver:3,gold:6,platinum:12};
const units=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,12})$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const id=v=>typeof v==='string'&&/^[1-9][0-9]{0,14}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function evaluatePackageAdmission({order,catalog,livePackage,policy,budget,snapshot,now=Date.now()}={}){
 const deny=reason=>({eligible:false,mayCheckout:false,mayDispatch:false,reason});
 if(!order||!Object.hasOwn(months,order.tier)||!Number.isInteger(order.connections)||order.connections<1||order.connections>5||order.kind!=='new_service'||order.currency!=='usd')return deny('invalid_order');
 const term=months[order.tier],retail=getRetailPrice(term,order.connections);
 if(order.amountCents!==retail?.totalCents)return deny('price_changed');
 if(catalog?.schemaVersion!==1||catalog.readOnly!==true||catalog.authorizesDispatch!==false||!Array.isArray(catalog.packages)||catalog.packages.length!==20)return deny('catalog_invalid');
 const entries=catalog.packages.filter(p=>p.tier===order.tier&&p.connections===order.connections);
 if(entries.length!==1)return deny('package_unverified');
 const p=entries[0];
 if(p.months!==term||p.priceCents!==order.amountCents||!id(p.packageId)||!hash(p.fingerprint)||!units(p.costUnits)||BigInt(p.costUnits)===0n)return deny('package_unverified');
 if(!snapshot||!id(snapshot.resellerId)||!Number.isFinite(now)||!Number.isFinite(snapshot.checkedAt)||snapshot.checkedAt>now||now-snapshot.checkedAt>30000||!units(snapshot.balanceUnits))return deny('provider_snapshot_unavailable');
 if(!livePackage||['tier','connections','months','priceCents','packageId','fingerprint','costUnits'].some(k=>livePackage[k]!==p[k]))return deny('provider_package_changed');
 // Standing policy must explicitly approve this exact package and catalog fingerprint.
 if(policy?.enabled!==true||policy.resellerId!==snapshot.resellerId||!Number.isFinite(policy.validUntil)||policy.validUntil<=now+90*60000||!Array.isArray(policy.packages)||!units(policy.maxDailyUnits)||!units(policy.minimumReserveUnits)||!count(policy.maxDailyOrders)||policy.maxDailyOrders===0)return deny('policy_unavailable');
 const approvals=policy.packages.filter(v=>v.packageId===p.packageId);
 if(approvals.length!==1||approvals[0].enabled!==true||approvals[0].fingerprint!==p.fingerprint||approvals[0].costUnits!==p.costUnits)return deny('package_not_authorized');
 if(budget?.includesUncertain!==true||!units(budget.reservedAndSpentUnits)||!units(budget.pendingCreditUnits)||!count(budget.reservedAndSpentOrders)||!count(budget.pendingOrders))return deny('budget_unavailable');
 const cost=BigInt(p.costUnits),pending=BigInt(budget.pendingCreditUnits);
 if(BigInt(snapshot.balanceUnits)<cost+pending+BigInt(policy.minimumReserveUnits))return deny('insufficient_reserve');
 if(BigInt(budget.reservedAndSpentUnits)+pending+cost>BigInt(policy.maxDailyUnits)||budget.reservedAndSpentOrders+budget.pendingOrders>=policy.maxDailyOrders)return deny('daily_capacity_unavailable');
 return {eligible:true,mayCheckout:false,mayDispatch:false,reason:'atomic_checkout_reservation_required',packageId:p.packageId,costUnits:p.costUnits,fingerprint:p.fingerprint};
}
