// No network or database writes. The ordinary release build supplies the actual
// restricted worker and authenticated, fresh package proof. Neither a public
// VITE flag nor a preview fixture can promote the choice interface.
import {paidChoiceProductionEnabled,paidChoiceAdmissionEnabled,approvedPaidChoiceBouquets,selectPaidChoiceBouquets} from '../_server/ks-paid-choice-production-gates.js';
const names=['USA Channels','Movies English','Series English'];
const derivedFlags=['VITE_KS_PAID_CHOICE_UI','VITE_KS_PAID_CHOICE_RELEASE_UI','VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED'];
export function clearPaidChoiceBuildFlags(env){
 // Explicit 0 also overrides any stale Vite dotenv file at build time.
 for(const k of derivedFlags)env[k]='0';
}
export function paidChoiceBuildMode(env,phase,approved){
 clearPaidChoiceBuildFlags(env);
 if(env.KS_PAID_CHOICE_ENABLED!=='true'){
  if(env.KS_PAID_CHOICE_CHECKOUT_ENABLED==='true')throw Error('Paid-choice admission requires mixed compatibility');
  return 'legacy';
 }
 if(phase!=='automatic'||!paidChoiceProductionEnabled(env)||env.VITE_KS_PUBLIC_CATALOG_UI!=='1'||env.VITE_KS_LIVE_PILOT_UI==='1'||env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1')throw Error('Paid-choice production build configuration invalid');
 const ids=approvedPaidChoiceBouquets(env),actual=JSON.parse(env.KS_PAID_CHOICE_APPROVED_BOUQUETS);
 if(!approved||Object.keys(approved).length!==3||names.some(n=>!Object.hasOwn(approved,n)||actual[n]!==approved[n])||ids.includes(13))throw Error('Paid-choice reviewed default bouquet mapping mismatch');
 if(!['true','false'].includes(env.KS_PAID_CHOICE_CHECKOUT_ENABLED))throw Error('Paid-choice checkout switch must be explicit');
 return paidChoiceAdmissionEnabled(env)?'admission':'completion';
}
export function checkPaidChoiceBuildCatalog(env,packages){
 // Called only with the exact 20 package mappings that passed the existing
 // production reseller/fingerprint/price verification.
 if(!Array.isArray(packages)||packages.length!==20)throw Error('Paid-choice catalog incomplete');
 for(const pkg of packages)selectPaidChoiceBouquets(pkg?.bouquetIds,env);
 return true;
}
export function applyPaidChoiceBuildFlags(env,mode,{databaseVerified=false,catalogVerified=false,phase,approved}={}){
 if(paidChoiceBuildMode(env,phase,approved)!==mode)throw Error('Paid-choice build policy changed');
 if(mode==='legacy')return;
 if(!['admission','completion'].includes(mode)||!paidChoiceProductionEnabled(env)||env.VITE_KS_PUBLIC_CATALOG_UI!=='1'||env.VITE_KS_LIVE_PILOT_UI==='1'||env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1'||databaseVerified!==true||catalogVerified!==true||((mode==='admission')!==paidChoiceAdmissionEnabled(env)))throw Error('Paid-choice release proof missing');
 if(mode==='completion'){
  env.VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED='1';
  return;
 }
 env.VITE_KS_PAID_CHOICE_UI='1';
 env.VITE_KS_PAID_CHOICE_RELEASE_UI='1';
}
