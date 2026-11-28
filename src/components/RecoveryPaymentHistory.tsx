import {useEffect,useState} from 'react';
import {callRecoveryCheckout} from '../lib/stripe';
type Receipt={tier:string;connections:number;duration_days:number;amount_cents:number;currency:string;recorded_at:string;test_mode:boolean};
export default function RecoveryPaymentHistory({accountId}:{accountId:string}){
 const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
 const [rows,setRows]=useState<Receipt[]>([]);
 useEffect(()=>{let active=true;void(async()=>{try{
 const r=await callRecoveryCheckout({action:'history'});
 if(r.accountId!==accountId||!Array.isArray(r.receipts)||r.receipts.length>50||r.receipts.some((x:Receipt)=>!['bronze','silver','gold','platinum'].includes(x.tier)||!Number.isInteger(x.connections)||x.connections<1||x.connections>5||!Number.isSafeInteger(x.amount_cents)||x.amount_cents<=0||x.currency!=='usd'||typeof x.test_mode!=='boolean'||!Number.isFinite(Date.parse(x.recorded_at))))throw Error('Invalid payment record');
 if(active){setRows(r.receipts);setState('ready');}
 }catch{if(active)setState('error');}})();return()=>{active=false;};},[accountId]);
 return <section className="rounded-xl border border-gray-800 bg-dark-100 p-5 sm:p-8"><h2 className="text-xl font-semibold text-white">Website payment history</h2><p className="mt-2 text-sm text-gray-400">Verified website receipts only. Sandbox payments are not real charges and do not grant streaming access.</p>{state==='loading'?<p className="mt-4 text-gray-300">Checking payment records…</p>:state==='error'?<p role="alert" className="mt-4 text-amber-200">Payment records could not be checked. Refresh subscription to try again. Do not pay again if you already paid.</p>:rows.length===0?<p className="mt-4 text-gray-300">No verified website payment receipts recorded for this account.</p>:<div className="mt-4 space-y-3">{rows.map((r,i)=><div key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-700 p-4"><div><p className="font-semibold capitalize text-white">{r.tier} · {r.connections} connection{r.connections===1?'':'s'} · {r.duration_days} days</p><p className="text-sm text-gray-400">{new Date(r.recorded_at).toLocaleString()}</p><p className="text-sm text-amber-300">{r.test_mode?'SANDBOX TEST — not a real charge':'Recorded payment — service activation separate'}</p></div><p className="font-bold text-white">{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(r.amount_cents/100)}</p></div>)}</div>}</section>;
}
