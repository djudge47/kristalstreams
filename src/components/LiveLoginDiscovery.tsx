import {useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
import LiveStreamingLogin from './LiveStreamingLogin';
export default function LiveLoginDiscovery({accountId}:{accountId:string}){
 const [reference,setReference]=useState<string|null>(null);
 useEffect(()=>{
  const c=new AbortController();setReference(null);let valid=true;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{if(event!=='INITIAL_SESSION'||session?.user.id!==accountId){valid=false;c.abort();setReference(null);}});
  void(async()=>{try{const {data,error}=await supabase.auth.getSession(),s=data.session;if(error||!s||s.user.id!==accountId||!valid)return;
   const r=await fetch('/api/ks-live-streaming-login',{method:'GET',cache:'no-store',redirect:'error',credentials:'same-origin',headers:{Authorization:'Bearer '+s.access_token,Accept:'application/json'},signal:c.signal});
   if(!r.ok||!valid)return;const v=await r.json();const current=await supabase.auth.getSession();
   if(valid&&!current.error&&current.data.session?.access_token===s.access_token&&v?.accountId===accountId&&typeof v.reference==='string'&&v.reference.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(v.reference)&&Object.keys(v).sort().join(',')==='accountId,reference')setReference(v.reference);
  }catch{/* no credentials or account details are logged */}})();
  return()=>{valid=false;c.abort();subscription.unsubscribe();};
 },[accountId]);
 return reference?<LiveStreamingLogin key={accountId+':'+reference} accountId={accountId} reference={reference}/>:null;
}
