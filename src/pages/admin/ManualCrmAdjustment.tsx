import { useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

type Values = { package_name: string | null; connections_allowed: number; expiration_at: string | null; account_status: string; monthly_price: number | null; renewal_at: string | null };
type Customer = Values & {id:string;external_id:number;trial:boolean;payment_status:string|null;source:string};
type Form = Record<keyof Values,string>;
const labels:Record<keyof Values,string>={package_name:'Package label',connections_allowed:'Connection limit',expiration_at:'Saved service expiration',account_status:'Saved service status',monthly_price:'Monthly CRM rate (USD)',renewal_at:'Billing renewal date'};
function iso(value:string|null){return value ? new Date(value).toISOString() : null;}
function local(value:string|null){if(!value)return '';const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);}
function display(key:keyof Values,value:string|number|null){return value===null?'Not set':key==='expiration_at'||key==='renewal_at'?new Date(String(value)).toLocaleString()+' ('+value+')':String(value);}
const className='w-full rounded-xl border border-gray-700 bg-gray-950 px-3 py-2.5 text-sm text-white';
export default function ManualCrmAdjustment({customer,onClose,onSaved}:{customer:Customer;onClose:()=>void;onSaved:()=>void}){
 const expected:Values={package_name:customer.package_name,connections_allowed:customer.connections_allowed,expiration_at:iso(customer.expiration_at),account_status:customer.account_status,monthly_price:customer.monthly_price===null?null:Number(customer.monthly_price),renewal_at:iso(customer.renewal_at)};
 const initial:Form={package_name:expected.package_name||'',connections_allowed:String(expected.connections_allowed),expiration_at:local(expected.expiration_at),account_status:expected.account_status,monthly_price:expected.monthly_price===null?'':String(expected.monthly_price),renewal_at:local(expected.renewal_at)};
 const [form,setForm]=useState<Form>(initial);
 const [reason,setReason]=useState('');
 const [review,setReview]=useState<Values|null>(null);
 const [saving,setSaving]=useState(false);
 const inFlight=useRef(false);
 const [error,setError]=useState('');
 const billingProtected=customer.trial||['trial','personal'].includes(customer.payment_status||'')||customer.source==='roomba_preview_trial';
 const enabled=import.meta.env.VITE_KS_CRM_MANUAL_ADJUSTMENT==='1';
 const change=(key:keyof Form,value:string)=>{setForm(f=>({...f,[key]:value}));setReview(null);setError('');};
 const prepare=()=>{
   try{
    const asDate=(key:'expiration_at'|'renewal_at')=>form[key]===initial[key]?expected[key]:form[key]?new Date(form[key]).toISOString():null;
    const next:Values={package_name:form.package_name.trim(),connections_allowed:Number(form.connections_allowed),expiration_at:asDate('expiration_at'),account_status:form.account_status,monthly_price:form.monthly_price.trim()===''?null:Number(form.monthly_price),renewal_at:asDate('renewal_at')};
    if(!next.package_name||next.package_name.length>160||!Number.isInteger(next.connections_allowed)||next.connections_allowed<1||next.connections_allowed>32||
       !['active','expired','suspended'].includes(next.account_status)||next.monthly_price!==null&&(!Number.isFinite(next.monthly_price)||next.monthly_price<0||next.monthly_price>10000||Math.abs(next.monthly_price*100-Math.round(next.monthly_price*100))>1e-7)||
       reason.trim().length<10||reason.trim().length>400||Array.from(reason.trim()).some(ch=>ch.charCodeAt(0)<32||ch.charCodeAt(0)===127))throw Error('Enter valid values and a reason (10–400 characters).');
    if((next.expiration_at!==expected.expiration_at||next.account_status!==expected.account_status)&&
      ((next.account_status==='active'&&(!next.expiration_at||Date.parse(next.expiration_at)<=Date.now()))||(next.account_status==='expired'&&(!next.expiration_at||Date.parse(next.expiration_at)>Date.now()))))throw Error('The selected service status must agree with the saved expiration.');
    if(JSON.stringify(next)===JSON.stringify(expected))throw Error('No changes to review.');
    setReview(next);setError('');
   }catch(e){setError(e instanceof Error?e.message:'Enter valid values.');}
 };
 const save=async()=>{
   if(!review||inFlight.current||!enabled)return;inFlight.current=true;setSaving(true);setError('');
   try{
    const {data}=await supabase.auth.getSession();if(!data.session?.access_token)throw Error('Please sign in again.');
    const res=await fetch('/api/ks-roomba-crm?view=manual-adjustment',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({customerId:customer.id,panelId:customer.external_id,expected,proposed:review,reason:reason.trim(),confirmed:true})});
    const result=await res.json();
    if(!res.ok||result.status!=='saved'||result.customerId!==customer.id)throw Error('Adjustment could not be verified. Close and refresh before retrying.');
    onSaved();
   }catch(e){setError(e instanceof Error?e.message:'Save outcome unknown. Refresh the record.');setReview(null);}
   finally{inFlight.current=false;setSaving(false);}
 };
 const input=(key:keyof Form,type='text',locked=false)=><label className="block text-sm text-gray-300">{labels[key]}<input className={className} type={type} step={type==='datetime-local'?'1':key==='monthly_price'?'0.01':undefined} value={form[key]} disabled={saving||!!review||locked} onChange={e=>change(key,e.target.value)}/></label>;
 return <div role="dialog" aria-modal="true" aria-label="Manual CRM adjustment" className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4">
 <section className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border border-gray-700 bg-gray-900 p-5 text-white sm:max-w-2xl sm:rounded-3xl">
 <h2 className="text-xl font-bold">Manual CRM adjustment</h2><p className="mt-1 text-sm text-gray-400">Panel ID {customer.external_id}</p>
 <p className="my-4 rounded-xl border border-cyan-900 bg-cyan-950/30 p-3 text-sm text-cyan-200">Saved CRM values only. No provider change, renewal, payment or credit use. Verify service details against XUI first.</p>
 {!enabled&&<p className="mb-3 text-sm text-amber-300">Review-only candidate. Saving is disabled.</p>}
 <div className="grid gap-4 sm:grid-cols-2">
 {input('package_name','text',billingProtected)}{input('connections_allowed','number',billingProtected)}
 {input('expiration_at','datetime-local')}
 <label className="block text-sm text-gray-300">Saved service status<select className={className} value={form.account_status} disabled={saving||!!review} onChange={e=>change('account_status',e.target.value)}>{!['active','expired','suspended'].includes(initial.account_status)&&<option value={initial.account_status}>{initial.account_status}</option>}<option value="active">Active</option><option value="expired">Expired</option><option value="suspended">Suspended</option></select></label>
 {input('monthly_price','number',billingProtected)}{input('renewal_at','datetime-local',billingProtected)}
 </div>
 <p className="mt-2 text-xs text-gray-400">Dates use your device time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Review includes the exact UTC timestamp. Monthly CRM rate is not a payment or full-term price.</p>
 {billingProtected&&<p className="mt-2 text-sm text-amber-300">Trial/personal plan and billing values are protected.</p>}
 <label className="mt-4 block text-sm text-gray-300">Reason for adjustment (required; do not enter credentials)<textarea className={className} rows={3} maxLength={400} value={reason} disabled={saving||!!review} onChange={e=>{setReason(e.target.value);setReview(null);}}/></label>
 {review&&<div className="mt-4 rounded-xl border border-gray-700 p-3"><h3 className="font-semibold">Review changed values</h3>{(Object.keys(labels) as (keyof Values)[]).filter(k=>expected[k]!==review[k]).map(k=><div key={k} className="border-b border-gray-800 py-2 text-sm"><p className="text-gray-400">{labels[k]}</p><p className="break-words">Before: {display(k,expected[k])}</p><p className="break-words text-cyan-200">After: {display(k,review[k])}</p></div>)}</div>}
 {error&&<p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
 <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-gray-700 px-4 py-2">Cancel</button>
 {review?<><button type="button" disabled={saving} onClick={()=>setReview(null)} className="rounded-xl border border-gray-700 px-4 py-2">Back</button><button type="button" disabled={saving||!enabled} onClick={()=>void save()} className="rounded-xl bg-red-600 px-4 py-2 font-semibold disabled:opacity-40">{saving?'Saving…':'Confirm CRM correction'}</button></>:<button type="button" onClick={prepare} className="rounded-xl bg-cyan-800 px-4 py-2 font-semibold">Review changes</button>}</div>
 </section></div>;
}
