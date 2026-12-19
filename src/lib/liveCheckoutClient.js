import {parsePaidStreamingCredentialChoice} from '../../_shared/ks-paid-choice-login.js';
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
export function checkedNewOrder(state){
 if(!state||typeof state.plan!=='string'||!Number.isInteger(state.connections)||state.connections<1||state.connections>5)return null;
 const entry=Object.entries(retailPlans).find(([,p])=>p.aliases.includes(state.plan));
 if(!entry)return null;
 const [plan,p]=entry,price=p.prices[state.connections-1]/100;
 if(state.interval!==p.interval||state.price!==price)return null;
 return {plan,connections:state.connections,interval:p.interval,price};
}
async function requestCheckout({enabled=false,order,confirmed=false,auth,storage,attemptKey,getAttempt,saveReference,resetExpiredAttempt,fetchImpl=fetch,assign,paidChoiceRehearsal=false,credentialChoice,resume=false}={}){
 if(!enabled)throw Error('Online checkout is locked.');
 const normalized=checkedNewOrder(order);
 if(!normalized||confirmed!==true)throw Error('Choose a valid new-service order.');
 let choice;
 if(paidChoiceRehearsal){
  if(resume===true){if(credentialChoice!==undefined)throw Error('Resume without entering credentials.');}
  else{const parsed=parsePaidStreamingCredentialChoice(credentialChoice);if(!parsed.ok)throw Error('Choose valid streaming credentials before continuing.');choice=parsed.choice;}
 }
 const {data,error}=await auth.getSession(),s=data?.session;
 if(error||!s?.access_token||!s.user?.id)throw Error('Sign in before checkout.');
 const key=attemptKey(s.user.id,normalized.plan,normalized.price,normalized.interval,normalized.connections,'new_service',true);
 if(paidChoiceRehearsal&&resume===true&&storage.getItem(key)===null)throw Error('No saved checkout was found. Choose your streaming login first.');
 const a=getAttempt(storage,key);
 const response=await fetchImpl('/api/ks-create-checkout',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+s.access_token,'Content-Type':'application/json',...(paidChoiceRehearsal?{'X-KS-Paid-Choice':'1'}:{})},body:JSON.stringify({...normalized,purchaseKind:'new_service',checkoutRequestId:a.requestId,...(a.reference?{checkoutReference:a.reference}:{}),...(choice?{credentialChoice:choice}:{})})});
 if(response.status===409&&typeof resetExpiredAttempt==='function'){
  let expired=null;try{expired=await response.json();}catch{/* Ambiguous result: retain the attempt. */}
  if(expired?.code==='checkout_expired_unpaid'&&expired.requestId===a.requestId&&/^cs_live_[A-Za-z0-9]+$/.test(expired.reference||'')&&(!a.reference||a.reference===expired.reference)){
   const current=await auth.getSession();
   if(current.error||current.data?.session?.user?.id!==s.user.id||current.data.session.access_token!==s.access_token)throw Error('Your sign-in changed. Retry the same order.');
   resetExpiredAttempt(storage,key,a.requestId,expired.reference);
   throw Error('Your previous checkout expired without payment. Review your order and click Continue again when ready.');
  }
 }
 if(!response.ok)throw Error('Checkout needs attention. Retry the same order or contact support. Do not pay again if you already paid.');
 const v=await response.json();
 if(!/^cs_live_[A-Za-z0-9]+$/.test(v?.reference||''))throw Error('Checkout verification needs attention.');
 const url=new URL(v.url);
 if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.port||url.username||url.password)throw Error('Checkout verification needs attention.');
 const current=await auth.getSession();
 if(current.error||current.data?.session?.user?.id!==s.user.id||current.data.session.access_token!==s.access_token)throw Error('Your sign-in changed. Retry the same order.');
 saveReference(storage,key,a.requestId,v.reference,true);
 assign(url.href);
}


// The original route never receives credential data, even if a caller supplies it.
export function requestVerifiedCheckout(options={}){return requestCheckout({...options,paidChoiceRehearsal:false,credentialChoice:undefined,resume:false});}
// Explicit gated choice request on the existing checkout function. No fallback
// to legacy checkout if the dedicated choice branch is unavailable.
export function requestPaidChoiceCheckout(options={}){return requestCheckout({...options,paidChoiceRehearsal:true});}
// Compatibility name used by the existing isolated tests.
export const requestPaidChoiceCheckoutRehearsal=requestPaidChoiceCheckout;
