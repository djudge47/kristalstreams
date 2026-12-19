import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Link,Navigate,useLocation} from 'react-router-dom';
import {supabase} from '../lib/supabase';
import {useVerifiedWebsiteAccount} from '../lib/useVerifiedWebsiteAccount';
import {existingLinkLive,existingLinkPreview} from '../lib/existingCustomerLinkFlags';
import {EXISTING_CUSTOMER_LOGIN_PATH,EXISTING_CUSTOMER_REGISTER_PATH,EXISTING_CUSTOMER_VERIFY_PATH} from '../../_shared/ks-existing-customer-navigation.js';
import {existingLinkInput} from '../../_shared/ks-existing-link-input.js';
import {checkExistingLink} from '../lib/existingLinkState';
import {connectAnotherSubscription} from '../../_shared/ks-existing-link-state.js';
import {useSupportRead} from '../lib/useSupportRead';
import type {SupportScope} from '../lib/support-tickets';

const primary='inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-semibold text-white hover:bg-red-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
const secondary='inline-flex min-h-12 items-center justify-center rounded-xl border border-gray-600 px-5 py-3 font-semibold text-white hover:border-red-400';
const field='min-h-12 w-full rounded-lg border border-gray-700 bg-black px-4 py-3 text-white focus:border-primary focus:outline-none';
const messages:Record<string,string>={
 username_email:'Enter the streaming username shown in your Kristal Streams app, not your website email address.',
 not_verified:'We could not verify this existing subscription. Check your exact streaming username and password. If you still cannot connect, contact support.',
 try_later:'Too many verification attempts. Wait at least 30 minutes before trying again.',
 sign_in_required:'Your website session has ended. Please sign in again.',
 unavailable:'Automatic verification is temporarily unavailable. Your current streaming service is unchanged. Try again later.'
};
function ConnectForm({accountId,preview=false}:{accountId:string;preview?:boolean}){
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<string|null>(null);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 const submit=async(event:FormEvent<HTMLFormElement>)=>{
   event.preventDefault();
   if(active.current)return;
   const form=event.currentTarget;
   const data=new FormData(form);
   const submittedUsername=data.get('streaming-login');
   const candidate=existingLinkInput({username:submittedUsername,password:data.get('streaming-secret'),ownerConfirmed:data.get('owner')==='on'});
   data.delete('streaming-secret');
   const passwordField=form.elements.namedItem('streaming-secret') as HTMLInputElement|null;
   if(passwordField)passwordField.value='';
   if(!candidate){setResult(typeof submittedUsername==='string'&&submittedUsername.includes('@')?'username_email':'not_verified');return;}
   if(preview){
     // Fixture visual demonstration only: never send any entered value or contact a service.
     const valid=candidate.username==='sample_stream'&&candidate.password==='DemoOnly123';
     candidate.password='';
     setResult(valid?'linked':'not_verified');
     return;
   }
   if(!existingLinkLive){candidate.password='';setResult('unavailable');return;}
   const controller=new AbortController();active.current=controller;setBusy(true);setResult(null);
   try {
     const {data:session,error}=await supabase.auth.getSession();
     const user=await supabase.auth.getUser();
     if(controller.signal.aborted)return;
     if(error||user.error||!session.session?.access_token||session.session.user.id!==accountId||
        user.data.user?.id!==accountId||!user.data.user?.email_confirmed_at){setResult('sign_in_required');return;}
     const response=await fetch('/api/ks-existing-customer-link',{
       method:'POST',cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer',signal:controller.signal,
       headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.session.access_token},
       body:JSON.stringify({...candidate,ownerConfirmed:true})});
     candidate.password='';
     const payload=await response.json().catch(()=>null);
     const next=payload?.code;
     if(!controller.signal.aborted)setResult(response.ok&&next==='linked'?'linked':
       typeof next==='string'&&next!=='username_email'&&Object.prototype.hasOwnProperty.call(messages,next)?next:'unavailable');
   }catch{if(!controller.signal.aborted)setResult('unavailable');}
   finally{candidate.password='';if(!controller.signal.aborted)setBusy(false);if(active.current===controller)active.current=null;}
 };
 if(result==='linked'&&!preview)return <Navigate replace to="/dashboard"/>;
 if(result==='linked')return <div role="status" className="space-y-5 rounded-xl border border-emerald-700 bg-emerald-950/30 p-5">
   <h2 className="text-2xl font-bold text-emerald-200">{preview?'Demo: subscription connected':'Subscription connected'}</h2>
   <p className="text-gray-200">{preview?'This demonstration used a fictional subscription. No account has been changed.':'Your existing service is linked to your website account. Your streaming login, connection allowance and service term have not changed.'}</p>
   {preview?<button type="button" className={secondary} onClick={()=>setResult(null)}>Try the demo again</button>:<Link className={primary} to="/dashboard">Open my dashboard</Link>}
 </div>;
 return <form onSubmit={submit} className="mt-6 space-y-5" autoComplete="off">
   {preview&&<div className="rounded-xl border border-amber-600/60 bg-amber-950/30 p-4 text-amber-100"><strong>Preview only — no real credentials.</strong><p className="mt-2">Try the sample username <code>sample_stream</code> and sample password <code>DemoOnly123</code>. This preview does not contact Roomba or connect any real account.</p></div>}
   <div><label className="mb-2 block font-semibold" htmlFor="existing-streaming-login">Streaming username</label><input id="existing-streaming-login" name="streaming-login" type="text" required maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field} disabled={busy} aria-describedby="streaming-username-help"/><p id="streaming-username-help" className="mt-2 text-sm text-gray-400">Enter the username from your TV or streaming app, not your website email.</p></div>
   <div><label className="mb-2 block font-semibold" htmlFor="existing-streaming-secret">Streaming password</label><input id="existing-streaming-secret" name="streaming-secret" type="password" required maxLength={128} autoComplete="off" className={field} disabled={busy} /><p className="mt-2 text-sm text-gray-400">Use the streaming password from your existing app, not your new website password. It is used once for verification and is not stored in the website account.</p></div>
   <label className="flex items-start gap-3 text-sm leading-6 text-gray-200"><input type="checkbox" name="owner" required disabled={busy} className="mt-1 h-5 w-5 accent-red-600"/><span>I am the subscription owner and authorize linking this service to my verified website account.</span></label>
   {result&&<div role="alert" className="rounded-xl border border-red-700/60 bg-red-950/30 p-4 text-red-100">{messages[result]||messages.unavailable}</div>}
   <button type="submit" disabled={busy} className={primary}>{busy?'Verifying your subscription…':preview?'Verify sample subscription':'Verify and connect'}</button>
   {!preview&&<Link to="/support" className="block text-center text-sm text-primary underline">Need help?</Link>}
 </form>;
}
function VerifiedConnection({accountId}:{accountId:string}){
 const {search}=useLocation();
 const load=useCallback((scope:SupportScope)=>checkExistingLink(accountId,scope.signal),[accountId]);
 const state=useSupportRead(accountId,load);
 if(state.status==='loading')return <p role="status" className="mt-6 text-gray-300">Checking for a connected subscription…</p>;
 if(state.status!=='ready'||state.value==='unavailable')return <div className="mt-6 space-y-3"><p role="alert" className="text-gray-300">We could not check whether your subscription is already connected. Your streaming service is unchanged.</p><Link to="/dashboard" className={primary}>Open my dashboard</Link><button type="button" className={secondary} onClick={()=>void state.reload()}>Check again</button></div>;
 if(state.value==='linked'&&!connectAnotherSubscription(search))return <Navigate replace to="/dashboard"/>;
 return <ConnectForm key={accountId} accountId={accountId}/>;
}
function LiveConnection(){
 const account=useVerifiedWebsiteAccount();
 if(account.status==='ready'&&account.accountId)return <VerifiedConnection key={account.accountId} accountId={account.accountId}/>;
 if(account.status==='loading')return <p role="status" className="mt-6 text-gray-300">Checking your website account…</p>;
 if(account.status==='unconfirmed')return <div className="mt-6 space-y-3"><p>Confirm your website email before connecting your subscription.</p><Link to={EXISTING_CUSTOMER_VERIFY_PATH} className={primary}>Confirm my email</Link></div>;
 if(account.status==='unavailable')return <div className="mt-6 space-y-3"><p role="alert">Your website account could not be checked.</p><button className={secondary} onClick={()=>void account.retry()}>Try again</button></div>;
 return <div className="mt-6 space-y-3"><p>Sign in to your verified website account first.</p><Link to={EXISTING_CUSTOMER_LOGIN_PATH} className={primary}>Sign in</Link><Link to={EXISTING_CUSTOMER_REGISTER_PATH} className={secondary}>Create my website account</Link></div>;
}
export default function ConnectExistingCustomer(){
 return <div className="min-h-screen bg-black px-4 py-12 sm:py-20 text-white">
   <section className="mx-auto max-w-2xl rounded-2xl border border-gray-700 bg-dark-100 p-6 sm:p-10">
     <Link to="/existing-customers" className="text-sm text-primary underline">Back to existing customers</Link>
     <h1 className="mt-4 text-3xl font-bold sm:text-4xl">Connect your existing subscription</h1>
     <p className="mt-4 text-lg text-gray-200">Verify your current streaming login and connect your subscription to the website automatically.</p>
     <p className="mt-5 rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-4 text-emerald-200">No new payment, trial, download or change to your streaming login.</p>
     {existingLinkPreview?<ConnectForm accountId="fixture" preview/>:existingLinkLive?<LiveConnection/>:<p className="mt-6" role="status">Automatic linking is not enabled yet. Your existing streaming service is unchanged.</p>}
   </section>
 </div>;
}

