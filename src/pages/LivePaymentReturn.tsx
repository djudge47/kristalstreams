import {Link,useSearchParams} from 'react-router-dom';
import {useRef,useState,useEffect} from 'react';
import {supabase} from '../lib/supabase';
import {livePaymentView} from '../lib/livePaymentView.js';
import {paymentStatusUiEnabled} from '../lib/liveCheckoutFlags';
export default function LivePaymentReturn(){
 const [params]=useSearchParams(),id=params.get('session_id')||'';
 const validReference=/^cs_live_[A-Za-z0-9]+$/.test(id)&&id.length<=200;
 const [message,setMessage]=useState({title:'Verify your payment',message:'Returning from Stripe does not confirm payment or streaming setup. Do not pay again if you submitted payment.'});
 const [busy,setBusy]=useState(false);const generation=useRef(0);
 useEffect(()=>()=>{generation.current++;},[id]);
 const check=async()=>{if(!paymentStatusUiEnabled||busy||!validReference)return;const g=++generation.current;setBusy(true);
 try{const {data,error}=await supabase.auth.getSession();if(error||!data.session)throw Error('Sign in to check your payment.');const s=data.session;
 const r=await fetch('/api/ks-payment-status',{method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+s.access_token,'Content-Type':'application/json'},body:JSON.stringify({sessionId:id})});if(!r.ok)throw Error('Payment status unavailable. Contact support if needed.');
 const v=livePaymentView(await r.json(),id);const current=await supabase.auth.getSession();if(current.error||current.data.session?.user.id!==s.user.id||current.data.session?.access_token!==s.access_token)throw Error('Your sign-in changed.');if(g===generation.current)setMessage(v);
 }catch{if(g===generation.current)setMessage({title:'Verification needs attention',message:'Sign in or contact support to check your payment. Do not pay again.'});}finally{if(g===generation.current)setBusy(false);}};
 return <main className="min-h-screen bg-dark-300 px-4 py-20 text-white"><section className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-dark-100 p-8"><h1 className="text-3xl font-bold">{message.title}</h1><p role="status" className="mt-5 text-gray-300">{message.message}</p>{!paymentStatusUiEnabled&&<p className="mt-4 text-amber-300">Preview only — payment verification is disabled.</p>}{!validReference&&<p className="mt-4 text-amber-300">No valid payment reference was supplied. Open the return page from your payment or contact support. Do not pay again.</p>}<button type="button" onClick={check} disabled={busy||!paymentStatusUiEnabled||!validReference} className="mt-6 w-full rounded-xl bg-primary p-4 disabled:opacity-50">Check payment status</button><div className="mt-6 flex flex-wrap gap-4"><Link className="underline" to="/login">Sign in</Link><Link className="underline" to="/dashboard">Dashboard</Link><Link className="underline" to="/support">Contact support</Link></div></section></main>;
}
