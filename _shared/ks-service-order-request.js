// Customer requests only. No payment, activation, provider action or authority is granted.
import {getRetailPrice,retailPlans} from './ks-retail-pricing.js';
export const RENEW_SERVICE_PATH='/client/support/new?request=renew-service';
export const UPGRADE_TRIAL_PATH='/client/support/new?request=upgrade-trial';
export function serviceOrderKind(search=''){
 const q=new URLSearchParams(search);
 if([...q.keys()].length!==1)return null;
 return q.get('request')==='renew-service'?'renew-service':q.get('request')==='upgrade-trial'?'upgrade-trial':null;
}
export function serviceOrderPath(kind){return kind==='renew-service'?RENEW_SERVICE_PATH:kind==='upgrade-trial'?UPGRADE_TRIAL_PATH:null;}
export function serviceOrderTitle(kind){return kind==='upgrade-trial'?'Upgrade your trial':'Renew your existing streaming service';}
export function serviceOrderTicket(kind,username,months,connections){
 if(!serviceOrderPath(kind)||typeof username!=='string'||! /^[A-Za-z0-9_.@+-]{1,128}$/.test(username.trim()))return null;
 const price=getRetailPrice(months,connections);
 if(!price)return null;
 const tier=Object.keys(retailPlans).find(t=>retailPlans[t].months===months);
 const label=tier.charAt(0).toUpperCase()+tier.slice(1);
 return {subject:kind==='upgrade-trial'?'Trial upgrade request':'Existing service renewal request',category:'Billing',priority:'normal',
 description:'Existing streaming username: '+username.trim()+'\nRequested plan: '+label+' · '+months+' month'+(months===1?'':'s')+' · '+connections+' connection'+(connections===1?'':'s')+'\nPublished full-term price (USD): $'+(price.totalCents/100).toFixed(2)+'\n\nPlease review whether my existing service can be '+(kind==='upgrade-trial'?'converted to paid service':'renewed')+' with the same streaming login. This request is not proof of ownership, payment, price agreement, or permission to edit the provider line. Verify ownership, service eligibility and the final quoted price before taking payment or making any changes. No payment has been made through this request.'};
}
