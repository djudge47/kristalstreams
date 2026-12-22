import {reviewBouquetSelection} from '../_shared/ks-bouquet-selection.js';
// Inputs must originate from authenticated, identity-verified provider reads.
// No transport, credentials, persistence or mutation is implemented here.
export function buildBouquetReadReview({line,packages,customer,resellerId,checkedAt}={}){
 if(!line || !customer || !Array.isArray(packages) ||
    !/^[1-9]\d{0,14}$/.test(String(customer.external_id)) ||
    line.id!==String(customer.external_id) || !customer.username ||
    line.username!==customer.username || !resellerId ||
    line.resellerId!==String(resellerId) ||
    !Number.isFinite(Date.parse(checkedAt)) ||
    !Number.isFinite(Date.parse(line.expiresAt)) ||
    !Number.isInteger(line.connections) || line.connections<1 ||
    ![line.enabled,line.adminEnabled,line.trial].every(v=>typeof v==='boolean'))
   throw new Error('Customer identity or service details could not be verified');
 const matches=packages.filter(p=>p.id===line.packageId);
 if(matches.length!==1) throw new Error('Current package could not be verified');
 const pkg=matches[0];
 const review=reviewBouquetSelection({current:line.bouquetIds,allowed:pkg.bouquets,selected:line.bouquetIds});
 return {lineId:line.id,packageId:pkg.id,packageName:pkg.name,
   current:review.original,allowed:[...pkg.bouquets].sort((a,b)=>a-b),
   checkedAt,mode:'read-only',providerWrites:false,databaseWrites:false,creditsSpent:0};
}
