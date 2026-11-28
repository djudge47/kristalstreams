import { useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
export default function RecoveryCheckout(){
 const active=useRef(false); const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [paid,setPaid]=useState(false);
 const sessionId=new URLSearchParams(window.location.search).get('session_id');
 async function run(action:'create'|'verify'|'check'){
  if(active.current)return;active.current=true;setBusy(true);setMessage('');
  try{
   const {data,error}=await supabase.auth.getSession();
   if(error||!data.session?.access_token||data.session.user.email?.toLowerCase()!=='dejudge67@gmail.com')throw new Error('Sign in with the verified recovery test customer account.');
   const {data:result,error:failure}=await supabase.functions.invoke('recovery-sandbox-checkout',{body:action==='verify'?{action,sessionId}:{action},headers:{Authorization:'Bearer '+data.session.access_token},signal:AbortSignal.timeout(50000)});
   if(failure||!result?.ok)throw new Error('Sandbox checkout could not be confirmed. Do not start another payment; use the same recovery test and contact support if needed.');
   if(action==='check'){setMessage('Sandbox authentication and database access verified. Ready for the test checkout.');return;}
   if(action==='create'){
    const url=new URL(result.url);
    if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.port||url.username||url.password||!/^cs_test_[A-Za-z0-9]+$/.test(result.reference||''))throw new Error('Invalid sandbox checkout response.');
    window.location.assign(url.href);return;
   }
   if(result.payment_recorded!==true||result.test_mode!==true||result.activated!==false||result.provider_activated!==false||result.receipt_reference!==sessionId)throw new Error('Receipt confirmation needs review. Do not pay again.');
   setPaid(true);setMessage('PASS: Sandbox payment recorded. No streaming account was activated.');
  }catch(e){setMessage(e instanceof Error?e.message:'Verification unavailable.');}finally{active.current=false;setBusy(false);}
 }
 return <main className="min-h-screen bg-gray-900 text-white px-5 py-20"><section className="max-w-xl mx-auto rounded-xl border border-gray-700 bg-gray-800 p-6 space-y-5"><p className="text-yellow-300 font-medium">RECOVERY PREVIEW — STRIPE SANDBOX ONLY</p><h1 className="text-3xl font-bold">Bronze test checkout</h1><p className="text-2xl font-semibold">$20.00 USD</p><p>1 connection · 30 days · one-time simulated payment</p><p className="text-gray-300">Only the confirmed recovery test customer may use this page. No real card, live charge or streaming activation.</p><a href="/login" className="underline text-blue-300">Sign in to the test customer account</a><div className="flex flex-col gap-3"><button disabled={busy} onClick={()=>run('check')} className="rounded border border-gray-500 px-4 py-3">Verify sandbox connection</button>{sessionId?<button disabled={busy||paid} onClick={()=>run('verify')} className="rounded bg-green-700 px-4 py-3 font-bold">Verify test payment and receipt</button>:<button disabled={busy||paid} onClick={()=>run('create')} className="rounded bg-blue-700 px-4 py-3 font-bold">Start Bronze sandbox checkout</button>}</div>{busy&&<p>Checking…</p>}{message&&<p role="status" className="rounded bg-gray-900 p-3">{message}</p>}</section></main>;
}
