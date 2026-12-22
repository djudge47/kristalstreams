import React,{useState} from 'react';
import {supabase} from '../../lib/supabase';
type Review={current:number[];allowed:number[];packageName:string;checkedAt:string};
// Provider panel directory exported 2026-12-22; labels only, not authorization.
const names:Record<number,string>={
  "1": "USA Channels",
  "3": "United Kingdom",
  "4": "Turkey",
  "5": "Spain",
  "6": "Pakistan",
  "7": "Malta",
  "8": "Kurdistan",
  "9": "Italy",
  "10": "Canada",
  "11": "Australia",
  "12": "Austria",
  "13": "Adults",
  "14": "Afghanistan",
  "15": "Africa",
  "16": "Albania",
  "17": "Arab",
  "18": "Armenia",
  "19": "Azarbaijan",
  "20": "Bangladesh",
  "21": "Belgium",
  "22": "Bulgaria",
  "23": "Caribbean",
  "25": "Czech",
  "26": "EX-YU",
  "27": "France",
  "29": "Germany",
  "30": "Greece",
  "31": "Hungary",
  "32": "India",
  "33": "Iran",
  "34": "Kazakhistan",
  "35": "Latino",
  "37": "Netherland",
  "39": "Poland",
  "40": "Portugal",
  "41": "Romania",
  "42": "Russia",
  "43": "Scandinavia",
  "47": "Ukraine",
  "50": "Israel",
  "55": "Philippines",
  "60": "Movies English",
  "63": "Series English",
  "64": "Movies Poland",
  "65": "Movies Spain",
  "66": "Movies Sweden",
  "67": "Movies Turkey",
  "68": "Movies French",
  "69": "Movies Germany",
  "70": "Albania Movies",
  "71": "EX-YU Movies",
  "72": "Italy Movies",
  "73": "Netherlands Movies",
  "75": "Greece Movies",
  "78": "Portugal Movies",
  "79": "Bosnia",
  "80": "Croatia",
  "81": "Cyprus",
  "82": "Dominican",
  "84": "Lithuania",
  "85": "Macedonia",
  "88": "Movies Arabic",
  "91": "China",
  "93": "Thailand",
  "94": "Vietnam",
  "97": "Arab Series",
  "99": "Latin Series",
  "101": "Hindi Series",
  "102": "Malaysia",
  "103": "Movies English Translated to Arabic",
  "104": "Indian movies",
  "107": "Turkish Series",
  "108": "Movies Philippines",
  "109": "Persian Movies",
  "110": "Movies Brazil",
  "111": "Bangladesh Movies",
  "112": "Movies Romania",
  "113": "Kurdish Series",
  "114": "Sri Lanka",
  "118": "Suriname",
  "119": "Korea",
  "120": "Slovakia",
  "121": "Cambodia",
  "122": "Germany Series",
  "123": "Italian Series",
  "124": "Pakistani Series",
  "125": "Movies Denmark",
  "126": "Movies Norway",
  "127": "Movies Nordic",
  "128": "French Series",
  "130": "Indonesia",
  "131": "Russian Series",
  "132": "Brazil Series",
  "133": "Chinese Series",
  "135": "Portugal Series",
  "137": "New Zealand",
  "139": "Taiwan",
  "140": "Kurdish Movies",
  "141": "Pakistan Movies",
  "142": "Spanish Series",
  "143": "Netherland Series",
  "144": "EXYU Series",
  "145": "Bangladesh Series",
  "146": "Mongolia",
  "158": "Russian Movies",
  "163": "Iranian Series",
  "165": "Japan",
  "168": "African Movies",
  "176": "Slovenia",
  "200": "Greece Series"
};
export default function CrmProgrammingReview({customerId,username}:{customerId:string;username:string}){
 const [review,setReview]=useState<Review|null>(null);
 const [selected,setSelected]=useState<number[]>([]);
 const [verified,setVerified]=useState('');
 const signature=review?JSON.stringify([review.checkedAt,[...selected].sort((a,b)=>a-b)]):'';
 const valid=!!review&&selected.length>0&&new Set(selected).size===selected.length&&selected.every(id=>Number.isSafeInteger(id)&&id>0&&review.allowed.includes(id));
 const [search,setSearch]=useState('');
 const [filter,setFilter]=useState<'all'|'current'|'selected'|'known'>('all');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 async function load(){
  setBusy(true);setVerified('');setError('');setReview(null);setSelected([]);
  try{
   const {data}=await supabase.auth.getSession();
   if(!data.session?.access_token)throw Error('Sign in as administrator.');
   const response=await fetch('/api/ks-roomba-crm?view=customer-programming&customerId='+encodeURIComponent(customerId),{headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store'});
   const body=await response.json();
   if(!response.ok){const step=['account','line','packages'].includes(body?.diagnostic?.step)?body.diagnostic.step:'request';const reason=['identity_mismatch','verification_failed','connection_failed','timeout'].includes(body?.diagnostic?.reason)?body.diagnostic.reason:'unavailable';setError(`Programming check failed: HTTP ${response.status}; ${step}; ${reason}. No changes were made.`);return;}
   const r=body.bouquetReview;
   if(body.mode!=='read-only'||body.databaseWrites!==false||!r||r.providerWrites!==false||!Array.isArray(r.current)||!Array.isArray(r.allowed)||!r.current.length||!r.current.every((id:number)=>r.allowed.includes(id))){setError('Programming response did not meet the read-only verification contract. No changes were made.');return;}
   setReview(r);setSelected([...r.current]);setSearch('');setFilter('all');
  }catch{setError('Verified programming is unavailable. No changes were made.');}
  finally{setBusy(false);}
 }
 return <details className="border-t border-gray-800 p-4"><summary className="cursor-pointer text-sm font-semibold text-amber-300">Manage Programming — preview</summary><div className="mt-3 space-y-2 text-sm text-gray-300"><p>Customer: {username}</p><button type="button" disabled={busy} onClick={()=>void load()} className="rounded-lg bg-gray-800 px-3 py-2">{busy?'Checking…':'Load current programming'}</button>{error&&<p role="alert">{error}</p>}{review?<><p>Verified package: {review.packageName}</p><p>Checked: {new Date(review.checkedAt).toLocaleString()}</p><div className="flex flex-wrap gap-2"><button type="button" className="rounded bg-gray-800 px-3 py-2" onClick={()=>setSelected([1,60,63].filter(id=>review.allowed.includes(id)))} disabled={![1,60,63].every(id=>review.allowed.includes(id))}>Select USA + English movies + series (preview)</button></div><p>Original: {review.current.length} · Proposed: {selected.length} · Added: {selected.filter(id=>!review.current.includes(id)).length} · Removed: {review.current.filter(id=>!selected.includes(id)).length}</p><input aria-label="Search bouquets" placeholder="Search name or ID" value={search} onChange={e=>setSearch(e.target.value)} className="rounded bg-gray-900 border border-gray-700 p-2"/><select aria-label="Filter bouquets" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className="rounded bg-gray-900 border border-gray-700 p-2"><option value="all">All eligible bouquets</option><option value="current">Currently active</option><option value="selected">Proposed selection</option><option value="known">Identified programming</option></select>{review.allowed.filter(id=>(filter==='all'||(filter==='current'&&review.current.includes(id))||(filter==='selected'&&selected.includes(id))||(filter==='known'&&!!names[id]))&&`${names[id]||'Unidentified bouquet'} ${id}`.toLowerCase().includes(search.trim().toLowerCase())).map(id=><label key={id} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(old=>e.target.checked?[...old,id]:old.filter(v=>v!==id))}/>{names[id]||'Unidentified bouquet'} (ID {id}) {review.current.includes(id)?' — currently active':''}</label>)}<div className="rounded-lg border border-gray-700 p-3 space-y-2"><p className="font-semibold">Proposed programming changes</p><p>Added: {selected.filter(id=>!review.current.includes(id)).map(id=>names[id]||`ID ${id}`).join(', ')||'None'}</p><p>Removed: {review.current.filter(id=>!selected.includes(id)).map(id=>names[id]||`ID ${id}`).join(', ')||'None'}</p><button type="button" disabled={!valid||busy} onClick={()=>setVerified(signature)} className="rounded bg-gray-800 px-3 py-2 disabled:opacity-50">Verify Proposed Changes</button>{verified&&verified===signature&&valid&&<p role="status" className="text-green-300">Local selection validation passed against the loaded package. No provider update attempted. Credit preservation and live update behavior are not verified.</p>}</div><p>Selected: {selected.length}. {selected.length===0?'Empty selection prohibited.':''}</p><button type="button" onClick={()=>setSelected([...review.current])}>Restore original selection in preview</button></>:<p>Current bouquets and package eligibility have not been verified.</p>}<p className="text-xs text-amber-200">Read-only review. No changes can be submitted.</p><button type="button" disabled className="rounded-lg border border-gray-700 px-3 py-2 opacity-50">Apply programming — locked</button></div></details>;
}
