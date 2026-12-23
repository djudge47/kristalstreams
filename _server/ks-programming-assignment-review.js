import {createHash} from 'node:crypto';
import {parseProgrammingConfig} from '../_shared/ks-programming-config.js';
import {VERIFIED_DEFAULT_IDS} from '../_shared/ks-programming-catalog.js';

// Pure review only: no provider transport, database mutation or payment action.
export function reviewNewSubscriptionProgramming({row,allowedIds,operation}={}){
 if(operation!=='new_subscription')throw Error('new_subscription_only');
 const {revision,draft}=parseProgrammingConfig(row);
 if(!Array.isArray(allowedIds)||!allowedIds.length||!allowedIds.every(id=>Number.isSafeInteger(id)&&id>0)||new Set(allowedIds).size!==allowedIds.length)throw Error('invalid_package_bouquets');
 const bouquetIds=draft.selected.map(name=>{
  if(!Object.prototype.hasOwnProperty.call(VERIFIED_DEFAULT_IDS,name))throw Error('bouquet_not_authorized');
  const id=VERIFIED_DEFAULT_IDS[name];
  if(!allowedIds.includes(id))throw Error('bouquet_not_in_package');
  return id;
 });
 return {revision,bouquetIds,mode:'review-only',providerWrites:false,databaseWrites:false,creditsSpent:0};
}

export function bindNewSubscriptionProgramming({row,provider,operation}={}){
 if(!provider||typeof provider.id!=='string'||!provider.id.match(/^[1-9][0-9]{0,11}$/)||!provider.fingerprint?.match(/^[a-f0-9]{64}$/))throw Error('invalid_package_binding');
 const review=reviewNewSubscriptionProgramming({row,allowedIds:provider.bouquetIds,operation});
 const binding={revision:review.revision,packageId:provider.id,packageFingerprint:provider.fingerprint,bouquetIds:[...review.bouquetIds].sort((a,b)=>a-b)};
 return {...review,...binding,fingerprint:createHash('sha256').update(JSON.stringify(binding)).digest('hex')};
}
