import {useRef,useState,useEffect} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {checkedNewOrder,requestVerifiedCheckout,requestPaidChoiceCheckout} from '../lib/liveCheckoutClient.js';
import {supabase} from '../lib/supabase';
import {checkoutAttemptKey,savedCheckoutAttempt,saveCheckoutReference,resetExpiredCheckoutAttempt} from '../lib/checkoutAttempt';
import {checkoutUiEnabled,pilotCheckoutUiEnabled,paidChoiceCheckoutUiEnabled} from '../lib/liveCheckoutFlags';
import StreamingCredentialChoiceForm from '../components/StreamingCredentialChoiceForm';
import type {StreamingCredentialChoice} from '../../_shared/ks-streaming-credential-choice.js';
import {pilotOrder} from '../../_shared/ks-pilot-ui.js';
import {RENEW_SERVICE_PATH,UPGRADE_TRIAL_PATH} from '../../_shared/ks-service-order-request.js';
export default function LiveCheckoutReview({pilot=false}:{pilot?:boolean}){
 const {state}=useLocation(),order=checkedNewOrder(pilot?pilotOrder:state),enabled=pilot?pilotCheckoutUiEnabled:(checkoutUiEnabled||paidChoiceCheckoutUiEnabled);
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const inFlight=useRef(false),[canResume,setCanResume]=useState(false);
 const paidChoice=!pilot&&paidChoiceCheckoutUiEnabled;
 useEffect(()=>{let current=true;
  if(!paidChoice||!order){setCanResume(false);return;}
  void supabase.auth.getSession().then(({data})=>{if(!current)return;const uid=data.session?.user.id;
   try{setCanResume(!!uid&&window.localStorage.getItem(checkoutAttemptKey(uid,order.plan,order.price,order.interval,order.connections,'new_service',true))!==null);}catch{setCanResume(false);}
  }).catch(()=>{if(current)setCanResume(false);});
  return()=>{current=false;};
 },[paidChoice,order?.plan,order?.price,order?.interval,order?.connections,busy]);
 const pay=async(credentialChoice?:StreamingCredentialChoice,resume=false)=>{if(inFlight.current||!enabled||!order||!confirmed)return;inFlight.current=true;setBusy(true);setError('');
 try{await (paidChoice?requestPaidChoiceCheckout:requestVerifiedCheckout)({enabled,order,confirmed,credentialChoice,resume,auth:supabase.auth,storage:window.localStorage,attemptKey:checkoutAttemptKey,getAttempt:savedCheckoutAttempt,saveReference:saveCheckoutReference,resetExpiredAttempt:resetExpiredCheckoutAttempt,assign:(url:string)=>window.location.assign(url)});}
 catch(e){setError(e instanceof Error?e.message:'Checkout needs review. Do not pay again.');}
 finally{inFlight.current=false;setBusy(false);}};
 return <main className="min-h-screen bg-dark-300 px-4 py-16 text-white"><section className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-dark-100 p-6 md:p-9">
 <Link to="/pricing" className="text-gray-300 underline">Back to plans</Link>
 <h1 className="mt-6 text-3xl font-bold">{pilot?'Restricted purchase pilot':'Review your order'}</h1>
 {pilot&&<p className="mt-3 text-gray-300">Only the designated account may purchase this fixed Bronze order. All other purchases are unavailable through this route.</p>}
 {!enabled&&<p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">Online purchasing is temporarily unavailable. This page cannot take payment. Contact support for help arranging service.</p>}
 {order?<><div className="mt-6 space-y-3 rounded-xl border border-white/10 p-5"><p className="text-xl font-semibold capitalize">{order.plan} plan</p><p>Billing: {order.interval}</p><p>Connections: {order.connections}</p><p className="border-t border-white/10 pt-4 text-2xl font-bold">Total: USD ${order.price.toFixed(2)}</p></div>
 {enabled&&<label className="mt-6 flex gap-3"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/><span>This is a new streaming service. I do not have an existing subscription or trial to renew or upgrade.</span></label>}
 <p className="mt-4 text-sm text-gray-300">Existing customers: <Link to={RENEW_SERVICE_PATH} className="underline">request renewal</Link> or <Link to={UPGRADE_TRIAL_PATH} className="underline">request a trial upgrade</Link> before paying. Support must check eligibility. Sign in with a confirmed website account before checkout.</p>
 {error&&<p role="alert" className="mt-4 text-red-300">{error}</p>}
 {enabled&&paidChoice?<div className="mt-6 space-y-4">
 <div className="rounded-xl border border-white/10 p-4 text-sm">
 <h2 className="font-semibold text-white">Programming included</h2>
 <ul className="mt-2 space-y-1 text-gray-300"><li>USA Channels</li><li>Movies English</li><li>Series English</li></ul>
 <p className="mt-2 text-xs text-gray-400">Adult programming is not included.</p>
 </div>
 <h2 className="text-lg font-semibold">Choose your streaming login</h2>
 <StreamingCredentialChoiceForm paid disabled={!confirmed||busy} onChoose={choice=>pay(choice)} submitLabel="Continue to secure Stripe payment"/>
 {canResume&&<button type="button" disabled={!confirmed||busy} onClick={()=>void pay(undefined,true)} className="w-full rounded-xl border border-white/20 p-3 font-semibold disabled:opacity-50">Resume previous checkout without re-entering your login</button>}
 </div>:enabled?<button type="button" disabled={!enabled||!confirmed||busy} onClick={()=>void pay()} className="mt-6 w-full rounded-xl bg-primary p-4 font-semibold disabled:cursor-not-allowed disabled:opacity-50">{busy?'Opening checkout…':enabled?'Continue to secure Stripe payment':'Secure checkout unavailable'}</button>:<Link to="/support" state={{scrollToContact:true}} className="mt-6 block w-full rounded-xl bg-primary p-4 text-center font-semibold">Contact support about this plan</Link>}
 <p className="mt-4 text-sm text-gray-400">{enabled?"Payment is handled by Stripe. Service setup occurs only after verification. ":"No payment can be submitted here. "}Do not pay again for an existing order.</p></>:<p className="mt-6">Choose a valid plan and connection count on the pricing page.</p>}
 <Link to="/login" className="mt-6 block underline">Sign in to your website account</Link>
 </section></main>;
}

