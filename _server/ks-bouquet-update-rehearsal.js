import {reviewBouquetSelection} from '../_shared/ks-bouquet-selection.js';
// Pure rehearsal only. Never calls provider or persists data.
export function rehearseBouquetUpdate({before,after,allowed,selected,creditsBefore,creditsAfter}={}){
 if(!before||!after) throw new Error('Missing snapshots');
 const review=reviewBouquetSelection({current:before.bouquetIds,allowed,selected});
 const fields=['id','username','password','resellerId','packageId','expiresAt','connections','enabled','adminEnabled','trial','notes','restrictions'];
 for(const field of fields){
   if(!Object.hasOwn(before,field)||!Object.hasOwn(after,field)||before[field]===undefined||after[field]===undefined) throw new Error('Incomplete preservation evidence: '+field);
   if(JSON.stringify(before[field])!==JSON.stringify(after[field])) throw new Error('Preservation mismatch: '+field);
 }
 if(!Number.isFinite(creditsBefore)||creditsBefore<0||creditsBefore!==creditsAfter) throw new Error('Credit balance not preserved');
 const observed=reviewBouquetSelection({current:after.bouquetIds,allowed,selected:after.bouquetIds}).original;
 if(JSON.stringify(observed)!==JSON.stringify(review.proposed)) throw new Error('Programming verification mismatch');
 return {mode:'fixture-only',verified:true,original:review.original,proposed:review.proposed,providerWrites:false,databaseWrites:false,creditsSpent:0};
}
