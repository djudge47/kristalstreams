import {useEffect,useRef,useState} from 'react';
import {supabase} from '../../lib/supabase';

type Login={username:string;password:string};
// Do not persist credentials, copy them automatically, or send them to logs.
// This is for the explicitly enabled original player login, not website auth.
export default function OriginalStreamingLoginRecovery({customerId,panelId}:{customerId:string;panelId:number}){
 const [login,setLogin]=useState<Login|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const hide=()=>{
  pending.current?.abort();pending.current=null;
  if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
  setLogin(null);setBusy(false);
 };
 useEffect(()=>{
  hide();setMessage('');
  const visibility=()=>{if(document.hidden)hide();};
  const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(event!=='INITIAL_SESSION')hide();});
  document.addEventListener('visibilitychange',visibility);window.addEventListener('blur',hide);window.addEventListener('pagehide',hide);
  return()=>{subscription.unsubscribe();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('blur',hide);window.removeEventListener('pagehide',hide);
    pending.current?.abort();pending.current=null;if(timer.current!==null)clearTimeout(timer.current);timer.current=null;};
 },[customerId,panelId]);
 const reveal=async()=>{
  if(pending.current||document.hidden)return;
  hide();setMessage('');setBusy(true);
  const ac=new AbortController();pending.current=ac;
  const deadline=window.setTimeout(()=>ac.abort(),45000);
  try{
   const {data,error}=await supabase.auth.getSession(),session=data.session;
   if(error||!session?.access_token)throw Error('Please sign in again as the administrator.');
   const r=await fetch('/api/ks-roomba-crm?view=original-login-recovery',{method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',signal:ac.signal,
    headers:{Authorization:'Bearer '+session.access_token,Accept:'application/json','Content-Type':'application/json'},
    body:JSON.stringify({customerId,confirmation:'SHOW ORIGINAL STREAMING LOGIN'})});
   const v=await r.json().catch(()=>null);
   if(!r.ok)throw Error(v?.error||'Original login is unavailable.');
   if(v?.customerId!==customerId||v.lineId!==String(panelId)||v.original!==true||typeof v.login?.username!=='string'||!/^[A-Za-z0-9_.-]{8,64}$/.test(v.login.username)||
     typeof v.login?.password!=='string'||!/^[A-Za-z0-9_-]{24,64}$/.test(v.login.password))throw Error('Original login could not be verified.');
   const latest=await supabase.auth.getSession();
   if(pending.current!==ac||ac.signal.aborted||document.hidden||latest.error||latest.data.session?.access_token!==session.access_token)return;
   setLogin({username:v.login.username,password:v.login.password});timer.current=setTimeout(hide,60000);
  }catch(e){if(pending.current===ac)setMessage(ac.signal.aborted?'Recovery timed out. No records were changed.':e instanceof Error?e.message:'Recovery unavailable.');}
  finally{window.clearTimeout(deadline);if(pending.current===ac){pending.current=null;setBusy(false);}}
 };
 return <section className="border-t border-gray-800 px-4 py-3 space-y-2">
   <h3 className="text-sm font-semibold text-white">Original streaming login</h3>
   <p className="text-xs text-gray-400">Read the originally issued credentials for this paid line. This does not change the XUI line, password or subscription. The original credentials may no longer work after a provider-side change.</p>
   {login?<><dl className="rounded-lg bg-black/30 p-3 text-sm space-y-2"><div><dt className="text-gray-400">Original username</dt><dd className="font-mono break-all text-white select-text">{login.username}</dd></div><div><dt className="text-gray-400">Original password</dt><dd className="font-mono break-all text-white select-text">{login.password}</dd></div></dl><button type="button" onClick={hide} className="min-h-11 rounded-lg border border-gray-600 px-3 text-sm">Hide original login</button><p className="text-xs text-gray-400">Hidden after one minute or when you leave this window.</p></>:
   <button type="button" disabled={busy} onClick={()=>void reveal()} className="min-h-11 rounded-lg border border-amber-500/40 px-3 text-sm font-semibold text-amber-200 disabled:opacity-50">{busy?'Retrieving original login…':'Show original streaming login'}</button>}
   {message&&<p role="alert" className="text-xs text-amber-200">{message}</p>}
 </section>;
}
