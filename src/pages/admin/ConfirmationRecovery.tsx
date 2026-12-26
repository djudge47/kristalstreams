import {useEffect,useRef,useState} from 'react';
import {supabase} from '../../lib/supabase';

type Review={reviewDigest:string;amountCents:number;tier:string;connections:number;expiresAt:string};
type Operation='inspect'|'approve'|'send';
const button='min-h-11 rounded-xl border border-gray-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40';
export default function ConfirmationRecovery(){
 const [review,setReview]=useState<Review|null>(null),[checked,setChecked]=useState(false),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const flight=useRef<AbortController|null>(null),terminal=useRef(false);
 useEffect(()=>{
  const invalidate=()=>{flight.current?.abort();flight.current=null;setReview(null);setApproved(false);setChecked(false);setBusy(false);if(terminal.current)setMessage('Send result requires reconciliation. Do not retry.');};
  const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e!=='INITIAL_SESSION')invalidate();});
  const hide=()=>{if(document.hidden)invalidate();};
  document.addEventListener('visibilitychange',hide);
  return()=>{subscription.unsubscribe();document.removeEventListener('visibilitychange',hide);flight.current?.abort();flight.current=null;};
 },[]);
 const run=async(operation:Operation)=>{
  if(flight.current||terminal.current||document.hidden||(operation!=='inspect'&&!review)||(operation==='approve'&&!checked)||(operation==='send'&&!approved))return;
  const c=new AbortController();flight.current=c;setBusy(true);setMessage('');
  const timer=window.setTimeout(()=>c.abort(),65000);
  const current=review;
  if(operation==='inspect'){setReview(null);setChecked(false);setApproved(false);}
  if(operation==='send'){terminal.current=true;setApproved(false);}
  try{
   const {data,error}=await supabase.auth.getSession(),session=data.session;
   if(error||!session?.access_token||c.signal.aborted)throw Error();
   const body=operation==='inspect'?{operation}:{operation,reviewDigest:current?.reviewDigest,confirmation:operation==='approve'?'REVIEWED ORIGINAL EMAIL':'SEND ONE CONFIRMATION'};
   const r=await fetch('/api/ks-live-operator',{method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',signal:c.signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token,'X-KS-Confirmation-Recovery':'1'},body:JSON.stringify(body)});
   const v=await r.json(),latest=await supabase.auth.getSession();
   if(flight.current!==c)return;
   if(c.signal.aborted||latest.error||latest.data.session?.access_token!==session.access_token)throw Error();
   if(!r.ok||v.status==='requires_review'||v.status==='locked')throw Error();
   if(operation==='inspect'&&v.status==='review_required'&&/^[a-f0-9]{64}$/.test(v.reviewDigest)&&Number.isSafeInteger(v.amountCents)&&Number.isSafeInteger(v.connections)&&typeof v.tier==='string'&&Number.isFinite(Date.parse(v.expiresAt))){
    setReview({reviewDigest:v.reviewDigest,amountCents:v.amountCents,tier:v.tier,connections:v.connections,expiresAt:v.expiresAt});
   }else if(operation==='approve'&&v.status==='approved'){setApproved(true);setMessage('Review recorded. No email has been sent.');}
   else if(operation==='send'&&v.status==='accepted'){setReview(null);setMessage('Email accepted by the provider. Inbox delivery is not confirmed.');}
   else throw Error();
  }catch{if(flight.current===c){setReview(null);setApproved(false);setChecked(false);setMessage(operation==='send'?'Send result requires reconciliation. Do not retry.':'Recovery unavailable or review expired. No send requested.');}}
  finally{window.clearTimeout(timer);if(flight.current===c){flight.current=null;setBusy(false);}}
 };
 return <section className="mb-5 space-y-3 rounded-xl border border-amber-500/30 bg-gray-950 p-4 text-gray-200">
  <h2 className="text-lg font-semibold text-white">Outstanding confirmation email</h2>
  <p className="text-sm">Review the single designated paid order. This cannot charge the customer, create a streaming account, or change their password.</p>
  <button type="button" className={button} disabled={busy||terminal.current} onClick={()=>void run('inspect')}>Inspect saved order</button>
  {review&&<div className="space-y-3">
   <p className="text-sm">{review.tier} · {review.connections} connection(s) · ${(review.amountCents/100).toFixed(2)} paid · Stored expiry {new Date(review.expiresAt).toLocaleString()}</p>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} disabled={busy||approved} onChange={e=>setChecked(e.target.checked)}/>I reviewed the original email provider history and found no acceptance for this confirmation.</label>
   <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy||!checked||approved||terminal.current} onClick={()=>void run('approve')}>Record review</button>
   <button type="button" className={button+' border-amber-500/50'} disabled={busy||!approved||terminal.current} onClick={()=>void run('send')}>Send one confirmation</button></div>
  </div>}
  {message&&<p role="status" className="text-sm text-amber-200">{message}</p>}
 </section>;
}
