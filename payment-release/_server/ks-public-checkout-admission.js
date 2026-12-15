// Narrow adapter for public checkout. Snapshot fields are produced by the
// server's read-only provider adapter, never copied from browser checkout data.
import {buildPaidPlanMapping,validateMappedPackage} from '../../_server/ks-roomba-plan-mapping.js';
import {creditUnits} from '../../_server/ks-paid-approval.js';
import {recoverPublicCheckout} from './ks-public-checkout-recovery.js';
import {automaticProductionEnabled} from './ks-live-worker-contract.js';
export function publicCheckoutRequested(env={}){
 return env.KS_PUBLIC_CATALOG_POLICY_ENABLED==='true'||env.KS_PUBLIC_CHECKOUT_ENABLED==='true'||env.VITE_KS_PUBLIC_CATALOG_UI==='1';
}
export function publicCheckoutEnabled(env={}){
 return publicCheckoutRequested(env)&&automaticProductionEnabled(env)
   &&env.KS_PUBLIC_CATALOG_POLICY_ENABLED==='true'
   &&env.KS_PUBLIC_CHECKOUT_ENABLED==='true'
   &&env.KS_PUBLIC_CATALOG_DAILY_UNITS==='47000000'
   &&env.VITE_KS_PUBLIC_CATALOG_UI==='1'&&env.VITE_KS_LIVE_PILOT_UI!=='1'
   &&env.KS_LIVE_CUSTOMER_ADMISSION_ENABLED==='true';
}
const defaultReadProvider=async env=>{
 const {createLiveProviderReadAdapter}=await import('./ks-live-provider-read.js');
 return createLiveProviderReadAdapter({env:{...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'false'}});
};
export function createPublicCheckoutAdmission({env={},admin,stripe,providerFactory=defaultReadProvider,now=Date.now}={}){
 return {async rpc(name,args){
   if(!publicCheckoutEnabled(env))throw Error('public_checkout_locked');
   if(name==='ks_bind_live_checkout_request'){
    return admin.rpc('ks_bind_public_new_checkout',args);
   }
   if(name!=='ks_reserve_live_checkout_request'||args?.p_kind!=='new_service'
     ||args?.p_origin!=='https://kristalstream.com')throw Error('public_checkout_denied');
   const allowed=['p_user_id','p_request_id','p_tier','p_connections','p_kind','p_origin','p_email'];
   if(Object.keys(args).sort().join(',')!==allowed.sort().join(','))throw Error('public_checkout_denied');
   // createBoundCheckout already verified the nonanonymous customer's
   // confirmed identity and exact retail price before invoking this RPC.
   await recoverPublicCheckout({admin,stripe,userId:args.p_user_id,requestId:args.p_request_id,now});
   const provider=await providerFactory(env);
   const snap=await provider.snapshot();
   const current=now();
   if(!Number.isFinite(snap?.checkedAt)||snap.checkedAt>current||current-snap.checkedAt>30000
      ||!/^[1-9][0-9]{0,14}$/.test(String(snap.account?.id)))throw Error('fresh_provider_quote_required');
   const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snap.checkedAt).toISOString(),packages:snap.packages});
   const entry=mapping.entries.find(v=>v.tier===args.p_tier&&v.connections===args.p_connections);
   const selected=validateMappedPackage(entry,snap.packages.find(p=>p.id===entry?.provider.id));
   const cost=creditUnits(selected.credits),balance=creditUnits(snap.account.credits);
   if(cost<=0n||balance<cost+2000000n)throw Error('public_checkout_capacity_unavailable');
   return admin.rpc('ks_reserve_public_new_checkout',{...args,p_reseller:String(snap.account.id),
      p_package:selected.id,p_fingerprint:entry.provider.fingerprint,p_cost:String(cost),p_balance:String(balance),
      p_checked_at:new Date(snap.checkedAt).toISOString()});
 }};
}
