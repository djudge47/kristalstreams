import {useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabase';
import {createLiveCredentialView,type CredentialView} from '../../_shared/ks-live-credential-view.js';
export default function LiveStreamingLogin({accountId,reference}:{accountId:string;reference:string}){
 const [view,setView]=useState<CredentialView>({kind:'idle'});
 const controller=useRef<ReturnType<typeof createLiveCredentialView>|null>(null);
 useEffect(()=>{
  setView({kind:'idle'});
  const c=createLiveCredentialView({accountId,reference,publish:setView,visible:()=>!document.hidden,fetcher:(...args)=>fetch(...args),getSession:async()=>{
   const {data,error}=await supabase.auth.getSession();
   return !error&&data.session?.access_token?{accountId:data.session.user.id,token:data.session.access_token}:null;
  }});
  controller.current=c;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   if(event!=='INITIAL_SESSION'||session?.user.id!==accountId)c.invalidate();
  });
  const visibility=()=>{if(document.hidden)c.hide();};
  const hide=()=>c.hide();
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',hide);
  window.addEventListener('blur',hide);
  void c.check();
  return()=>{c.dispose();controller.current=null;subscription.unsubscribe();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('blur',hide);};
 },[accountId,reference]);
 return <section aria-label="Secure streaming login" className="mt-4 rounded-xl border border-emerald-400/20 bg-dark-100 p-4">
  <h4 className="font-semibold text-white">Your streaming login</h4>
  <p className="mt-2 text-sm text-gray-300">Your streaming player login is separate from your website password.</p>
  {view.kind==='ready'&&<button type="button" className="mt-3 min-h-12 rounded-xl bg-primary px-4 font-semibold text-white" onClick={()=>void controller.current?.reveal()}>Show streaming login</button>}
  {(view.kind==='checking'||view.kind==='revealing')&&<p role="status" className="mt-3 text-sm text-gray-400">Checking your secure login…</p>}
  {view.kind==='revealed'&&<div className="mt-3 space-y-3"><dl className="space-y-2"><div><dt className="text-sm text-gray-400">Streaming username</dt><dd className="break-all font-mono text-white">{view.login.username}</dd></div><div><dt className="text-sm text-gray-400">Streaming password</dt><dd className="break-all font-mono text-white">{view.login.password}</dd></div></dl><button type="button" className="min-h-12 rounded-xl border border-gray-600 px-4 text-white" onClick={()=>controller.current?.hide()}>Hide login</button><p className="text-xs text-gray-400">Hidden after one minute or when you leave this window. Keep your credentials private.</p></div>}
  {['idle','error','unavailable'].includes(view.kind)&&<><p role="status" className="mt-3 text-sm text-gray-300">Secure login not currently available. If you already paid, do not pay again. Contact support for help.</p><button type="button" className="min-h-12 text-primary underline" onClick={()=>void controller.current?.check()}>Check login again</button></>}
  {view.kind==='signed_out'&&<p role="status" className="mt-3 text-sm text-gray-300">Your session changed. Sign in again to view your own login.</p>}
 </section>;
}
