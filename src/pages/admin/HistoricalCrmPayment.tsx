import {useRef,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {amountToCents,paymentMethods,paymentMethodLabel} from '../../../_shared/ks-crm-renewal-payment.js';
import type {CrmPaymentSummary} from '../../../_shared/ks-crm-payment-summary.js';

type Customer={id:string;external_id:number;username:string;customer_name:string|null};
type Values={amountCents:number;paidDate:string;method:string};
const inputClass='w-full rounded-xl border border-gray-700 bg-gray-950 px-3 py-2.5 text-sm text-white';
const dateKey=(v:string|Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(v instanceof Date?v:new Date(v));
const money=(c:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
export default function HistoricalCrmPayment({customer,payment,onClose,onSaved}:{customer:Customer;payment:CrmPaymentSummary|null;onClose:()=>void;onSaved:()=>void}){
 const expected:Values|null=payment?{amountCents:Math.round(Number(payment.amount)*100),paidDate:dateKey(payment.paid_at),method:payment.payment_method.replace(/^manual_historical_/,'')}:null;
 const [amount,setAmount]=useState(expected?(expected.amountCents/100).toFixed(2):'');
 const [paidDate,setPaidDate]=useState(expected?.paidDate??'');
 const [method,setMethod]=useState(expected?.method??'');
 const [reason,setReason]=useState('');
 const [review,setReview]=useState<{values:Values;operationId:string}|null>(null);
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const busy=useRef(false);
 const enabled=import.meta.env.VITE_KS_CRM_HISTORICAL_PAYMENT==='1';
 const prepare=()=>{
  try{
   const cents=amountToCents(amount);
   if(!cents||!paidDate||paidDate<'2000-01-01'||paidDate>dateKey(new Date())||!Object.prototype.hasOwnProperty.call(paymentMethods,method)||reason.trim().length<3||reason.trim().length>400||Array.from(reason).some(ch=>ch.charCodeAt(0)<32||ch.charCodeAt(0)===127))throw Error('Enter the actual amount, original payment date, method and reason.');
   const values={amountCents:cents,paidDate,method};
   if(expected&&JSON.stringify(expected)===JSON.stringify(values))throw Error('No payment changes to review.');
   setReview({values,operationId:crypto.randomUUID()});setError('');
  }catch(e){setError(e instanceof Error?e.message:'Check the payment details.');}
 };
 const save=async()=>{
  if(!enabled||!review||busy.current)return;
  busy.current=true;setSaving(true);setError('');
  try{
   const {data}=await supabase.auth.getSession();if(!data.session?.access_token)throw Error('Sign in again.');
   const res=await fetch('/api/ks-roomba-crm?view=historical-payment',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({customerId:customer.id,panelId:customer.external_id,operationId:review.operationId,paymentId:payment?.id??null,expected,proposed:review.values,reason:reason.trim(),confirmed:true})});
   const r=await res.json();
   if(!res.ok||r.status!=='saved'||r.customerId!==customer.id||r.operationId!==review.operationId||r.paymentId!==(payment?.id??review.operationId))throw Error('Payment not verified. Check History before retrying; a matching receipt may already exist.');
   onSaved();
  }catch(e){setError(e instanceof Error?e.message:'Payment not verified. Check History before retrying.');}
  finally{busy.current=false;setSaving(false);}
 };
 const locked=!!review||saving;
 const summary=(v:Values)=>money(v.amountCents)+' · '+v.paidDate+' · '+paymentMethodLabel(v.method);
 return <div role="dialog" aria-modal="true" aria-label="Record manual payment" className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4">
 <section className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border border-gray-700 bg-gray-900 p-5 text-white sm:max-w-2xl sm:rounded-3xl">
 <h2 className="text-xl font-bold">{payment?'Correct manual payment':'Record manual payment'}</h2>
 <p className="mt-1 text-sm text-gray-400">{customer.customer_name||customer.username} · Panel ID {customer.external_id}</p>
 <p className="my-4 rounded-xl border border-cyan-900 bg-cyan-950/30 p-3 text-sm text-cyan-200">Record money already received. No new charge, renewal, service change or change to plan price. This receipt does not establish that the current term is paid.</p>
 {!enabled&&<p className="mb-3 text-sm text-amber-300">Review-only candidate. Saving is disabled.</p>}
 <div className="grid gap-4 sm:grid-cols-2">
 <label className="block text-sm text-gray-300">Actual amount received (USD)<input className={inputClass} type="number" min="0.01" max="10000" step="0.01" value={amount} disabled={locked} onChange={e=>setAmount(e.target.value)}/></label>
 <label className="block text-sm text-gray-300">Original payment date (New York)<input className={inputClass} type="date" min="2000-01-01" max={dateKey(new Date())} value={paidDate} disabled={locked} onChange={e=>setPaidDate(e.target.value)}/></label>
 <label className="block text-sm text-gray-300">Payment method<select className={inputClass} value={method} disabled={locked} onChange={e=>setMethod(e.target.value)}><option value="">Select method</option>{Object.entries(paymentMethods).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
 <p className="text-sm text-gray-300">Receipt status: <span className="text-green-300">Paid</span></p>
 </div>
 <label className="mt-4 block text-sm text-gray-300">Reason / reference (required; no credentials)<textarea className={inputClass} rows={3} maxLength={400} disabled={locked} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 {review&&<div className="mt-4 rounded-xl border border-gray-700 p-3"><h3 className="font-semibold">Review receipt</h3>{expected&&<p className="break-words">Before: {summary(expected)}</p>}<p className="break-words text-cyan-200">After: {summary(review.values)}</p><p className="text-sm text-gray-400">{reason.trim()}</p></div>}
 {error&&<p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
 <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-gray-700 px-4 py-2">Cancel</button>
 {review?<><button type="button" disabled={saving} onClick={()=>setReview(null)} className="rounded-xl border border-gray-700 px-4 py-2">Back</button><button type="button" disabled={saving||!enabled} onClick={()=>void save()} className="rounded-xl bg-red-600 px-4 py-2 font-semibold disabled:opacity-40">{saving?'Saving…':'Confirm received payment'}</button></>:<button type="button" onClick={prepare} className="rounded-xl bg-cyan-800 px-4 py-2 font-semibold">Review payment</button>}</div>
 </section></div>;
}
