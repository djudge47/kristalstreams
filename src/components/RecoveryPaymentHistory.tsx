import {useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
type Receipt={tier:string;connections:number;duration_days:number;amount_cents:number;currency:string;recorded_at:string;test_mode:boolean};
export default function RecoveryPaymentHistory({accountId}:{accountId:string}){
 const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
 const [rows,setRows]=useState<Receipt[]>([]);
 const [hasMore,setHasMore]=useState(false),[owner,setOwner]=useState('');
 useEffect(()=>{
  let active=true;
  const controller=new AbortController();
  const clear=()=>{setRows([]);setHasMore(false);setOwner('');};
  const clearDeadline=window.clearTimeout.bind(window);
  const timer=window.setTimeout(()=>{controller.abort();if(active){clear();setState('error');}},20000);
  setState('loading');clear();
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
   if(session?.user.id!==accountId){active=false;controller.abort();clearDeadline(timer);clear();setState('error');}
  });
  void(async()=>{try{
   const {data,error}=await supabase.auth.getSession();
   if(error||data.session?.user.id!==accountId||!data.session.access_token||controller.signal.aborted)throw Error('Account changed');
   const response=await fetch('/api/ks-payment-status?view=receipt-history',{method:'GET',cache:'no-store',redirect:'error',signal:controller.signal,headers:{Authorization:'Bearer '+data.session.access_token,Accept:'application/json'}});
   if(!response.ok)throw Error('Unavailable');
   const r=await response.json();
   if(r.accountId!==accountId||typeof r.hasMore!=='boolean'||!Array.isArray(r.receipts)||r.receipts.length>50||r.receipts.some((x:Receipt)=>!x||!['bronze','silver','gold','platinum'].includes(x.tier)||!Number.isInteger(x.connections)||x.connections<1||x.connections>5||!Number.isInteger(x.duration_days)||x.duration_days<=0||!Number.isSafeInteger(x.amount_cents)||x.amount_cents<=0||x.currency!=='usd'||typeof x.test_mode!=='boolean'||!Number.isFinite(Date.parse(x.recorded_at))))throw Error('Invalid payment record');
   const after=await supabase.auth.getSession();
   if(after.error||after.data.session?.user.id!==accountId)throw Error('Account changed');
   if(active&&!controller.signal.aborted){setRows(r.receipts);setHasMore(r.hasMore);setOwner(accountId);setState('ready');}
  }catch{if(active){clear();setState('error');}}finally{clearDeadline(timer);}})();
  return()=>{active=false;controller.abort();clearDeadline(timer);subscription.unsubscribe();};
 },[accountId]);
 return <section className="rounded-xl border border-gray-800 bg-dark-100 p-5 sm:p-8"><h2 className="text-xl font-semibold text-white">Website payment history</h2><p className="mt-2 text-sm text-gray-400">Verified website checkout receipts only. A receipt may also appear in your streaming service payment history; do not add the two lists together. Earlier payments made outside the website are listed in your linked service records when recorded. Sandbox payments are not real charges and do not grant streaming access.</p>{state==='loading'?<p className="mt-4 text-gray-300">Checking payment records…</p>:state==='error'?<p role="alert" className="mt-4 text-amber-200">Payment records could not be checked. Refresh subscription to try again. Do not pay again if you already paid.</p>:owner!==accountId?<p className="mt-4 text-gray-300">Checking payment records…</p>:rows.length===0?<p className="mt-4 text-gray-300">No verified website payment receipts recorded for this account.</p>:<div className="mt-4 space-y-3">{rows.map((r,i)=><div key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-700 p-4"><div><p className="font-semibold capitalize text-white">{r.tier} · {r.connections} connection{r.connections===1?'':'s'} · {r.duration_days} days</p><p className="text-sm text-gray-400">{new Date(r.recorded_at).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})}</p><p className="text-sm text-amber-300">{r.test_mode?'SANDBOX TEST — not a real charge':'Recorded payment — service activation separate'}</p></div><p className="font-bold text-white">{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(r.amount_cents/100)}</p></div>)}{hasMore&&<p className="text-sm text-gray-400">Showing your 50 most recent website receipts. Contact support for older records.</p>}</div>}</section>;
}
