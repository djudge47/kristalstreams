import {buildPaidPlanMapping,validateMappedPackage} from './ks-roomba-plan-mapping.js';
import {creditUnits} from './ks-paid-approval.js';
import {createPaidReadAdapter} from './ks-paid-provider-read.js';
const fingerprint='f1cec4c8581d4e741450f3e1fe57160807cf8ee31e8c0f8db41efcff8bcbb326';
export function reviewSavedProviderSnapshot(snapshot,now=Date.now()){
 if(!Number.isSafeInteger(snapshot?.checkedAt)||snapshot.checkedAt>now||now-snapshot.checkedAt>30000||!Array.isArray(snapshot.packages)||!(/^[1-9]\d{0,14}$/.test(String(snapshot.account?.id))))throw Error('fresh_provider_review_required');
 const m=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snapshot.checkedAt).toISOString(),packages:snapshot.packages});
 const entry=m.entries.find(x=>x.tier==='bronze'&&x.connections===1);
 const selected=validateMappedPackage(entry,snapshot.packages.find(x=>x.id===entry?.provider.id));
 const balance=creditUnits(snapshot.account.credits),cost=creditUnits(selected.credits);
 if(String(selected.id)!=='2'||entry.provider.fingerprint!==fingerprint||selected.duration.count!==1||selected.maxConnections!==1||selected.bouquetIds.length!==110||cost!==1000000n||balance<cost||entry.customerPriceCents!==2000)throw Error('saved_provider_review_changed');
 return {providerReviewReady:true,providerPackageId:'2',providerPackageMonths:1,providerConnections:1,providerBouquetCount:110,creditCost:Number(cost)/1e6,availableCredits:Number(balance)/1e6,projectedCredits:Number(balance-cost)/1e6,providerCheckedAt:new Date(snapshot.checkedAt).toISOString(),providerWrites:0,databaseWrites:0,mayDispatch:false,approvalIssued:false};
}
export async function reviewSavedProvider(env=process.env){
 return reviewSavedProviderSnapshot(await createPaidReadAdapter({env}).snapshot());
}
