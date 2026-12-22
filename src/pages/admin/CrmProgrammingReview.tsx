import React,{useState} from 'react';
import {supabase} from '../../lib/supabase';
type Review={current:number[];allowed:number[];packageName:string;checkedAt:string};
const names:Record<number,string>={1:'USA Channels',60:'Movies English',63:'Series English',13:'Optional adult programming'};
export default function CrmProgrammingReview({customerId,username}:{customerId:string;username:string}){
 const [review,setReview]=useState<Review|null>(null);
 const [selected,setSelected]=useState<number[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 async function load(){
  setBusy(true);setError('');setReview(null);setSelected([]);
  try{
   const {data}=await supabase.auth.getSession();
   if(!data.session?.access_token)throw Error('Sign in as administrator.');
   const response=await fetch('/api/ks-roomba-crm?view=customer-programming&customerId='+encodeURIComponent(customerId),{headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store'});
   const body=await response.json();
   if(!response.ok){const step=['account','line','packages'].includes(body?.diagnostic?.step)?body.diagnostic.step:'request';const reason=['identity_mismatch','verification_failed','connection_failed','timeout'].includes(body?.diagnostic?.reason)?body.diagnostic.reason:'unavailable';setError(`Programming check failed: HTTP ${response.status}; ${step}; ${reason}. No changes were made.`);return;}
   const r=body.bouquetReview;
   if(body.mode!=='read-only'||body.databaseWrites!==false||!r||r.providerWrites!==false||!Array.isArray(r.current)||!Array.isArray(r.allowed)||!r.current.length||!r.current.every((id:number)=>r.allowed.includes(id))){setError('Programming response did not meet the read-only verification contract. No changes were made.');return;}
   setReview(r);setSelected([...r.current]);
  }catch{setError('Verified programming is unavailable. No changes were made.');}
  finally{setBusy(false);}
 }
 return <details className="border-t border-gray-800 p-4"><summary className="cursor-pointer text-sm font-semibold text-amber-300">Manage Programming — preview</summary><div className="mt-3 space-y-2 text-sm text-gray-300"><p>Customer: {username}</p><button type="button" disabled={busy} onClick={()=>void load()} className="rounded-lg bg-gray-800 px-3 py-2">{busy?'Checking…':'Load current programming'}</button>{error&&<p role="alert">{error}</p>}{review?<><p>Verified package: {review.packageName}</p><p>Checked: {new Date(review.checkedAt).toLocaleString()}</p>{review.allowed.map(id=><label key={id} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(old=>e.target.checked?[...old,id]:old.filter(v=>v!==id))}/>{names[id]||'Bouquet'} (ID {id})</label>)}<p>Selected: {selected.length}. {selected.length===0?'Empty selection prohibited.':''}</p><button type="button" onClick={()=>setSelected([...review.current])}>Restore original selection in preview</button></>:<p>Current bouquets and package eligibility have not been verified.</p>}<p className="text-xs text-amber-200">Read-only review. No changes can be submitted.</p><button type="button" disabled className="rounded-lg border border-gray-700 px-3 py-2 opacity-50">Apply programming — locked</button></div></details>;
}
