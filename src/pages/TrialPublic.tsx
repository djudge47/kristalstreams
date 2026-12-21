import {useEffect,useRef,useState,useCallback} from 'react';
import type {Session} from '@supabase/supabase-js';
import {Link} from 'react-router-dom';
import {Download} from 'lucide-react';
import {supabase} from '../lib/supabase';
import {apkPath} from '../lib/device-install-guides';
import StreamingCredentialChoiceForm from '../components/StreamingCredentialChoiceForm';
import type {StreamingCredentialChoice} from '../../_shared/ks-streaming-credential-choice.js';

import {UPGRADE_TRIAL_PATH} from '../../_shared/ks-service-order-request.js';

type TrialStatus={state:string;attemptId?:string;expiresAt?:string;email?:string;login?:{displayName:string;username:string;password:string}};
export default function TrialPublic(){
 const [session,setSession]=useState<Session|null>(null),[checking,setChecking]=useState(true),[result,setResult]=useState<TrialStatus|null>(null),[busy,setBusy]=useState(false),[login,setLogin]=useState<TrialStatus['login']>(),[show,setShow]=useState(false),[error,setError]=useState('');
 const active=useRef<Session|null>(null),generation=useRef(0),running=useRef(false);
 useEffect(()=>{
  let mounted=true,observed=false;
  const sessionGeneration=generation,sessionRef=active;
  const replace=(next:Session|null)=>{if(!mounted)return;const changed=active.current?.access_token!==next?.access_token;if(changed){generation.current++;running.current=false;setBusy(false);setLogin(undefined);setShow(false);setResult(null);setError('');}active.current=next;setSession(next);setChecking(false);};
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>{observed=true;replace(next);});
  void supabase.auth.getSession().then(({data})=>{if(!observed)replace(data.session);}).catch(()=>{if(!observed)replace(null);});
  return()=>{mounted=false;sessionGeneration.current++;sessionRef.current=null;subscription.unsubscribe();};
 },[]);
 const request=useCallback(async(action:string,fields:Record<string,unknown>={}):Promise<TrialStatus>=>{
  const original=active.current;if(!original)return {state:'sign_in_required'};
  const version=generation.current;
  const response=await fetch('/api/ks-trial-public',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+original.access_token,'Content-Type':'application/json'},body:JSON.stringify({action,...fields})});
  const payload=await response.json().catch(()=>({state:'unavailable'}));
  if(version!==generation.current||active.current?.access_token!==original.access_token)throw Error('session_changed');
  return payload;
 },[]);
 const run=useCallback(async(action:string,fields:Record<string,unknown>={})=>{
  if(running.current)return;running.current=true;const version=generation.current;setBusy(true);setError('');
  try{
   const next=await request(action,fields);if(version!==generation.current)return;
   if(next.state==='reauth_required'){setLogin(undefined);setShow(false);setError('For your security, sign back into your website account, then return here.');return;}
   if(action==='credentials'){setLogin(next.state==='credentials_ready'?next.login:undefined);setShow(false);if(!next.login)setError('Streaming login is unavailable. Check your trial status.');}
   else if(action==='notify'){setResult(r=>r?{...r,email:next.email}:r);}
   else if(action==='start'&&next.state==='invalid_credentials'){setError('Check your streaming username and password and try again.');}
   else{setResult(next);if(next.state!=='credentials_ready'){setLogin(undefined);setShow(false);}}
  }catch{if(version===generation.current)setError('The result could not be checked. Use Check status before attempting another activation.');}
  finally{if(version===generation.current){running.current=false;setBusy(false);}}
 },[request]);
 const accessToken=session?.access_token;
 useEffect(()=>{if(accessToken)void run('status');},[accessToken,run]);
 const signedIn=!!session;
 return <main className="min-h-screen bg-black py-24 px-4 text-white"><section className="mx-auto max-w-xl rounded-2xl border border-zinc-800 bg-zinc-950 p-6 sm:p-10">
  <h1 className="text-3xl font-bold text-amber-300">Kristal Streams free trial</h1><p className="mt-3 text-zinc-300">36 hours · One streaming connection · No payment required.</p>
  {checking?<p className="mt-6" role="status">Checking your account…</p>:!signedIn?<div className="mt-6 space-y-4"><p>Create a website account and confirm your email, then choose your streaming login. Trial availability is limited and checked automatically.</p><Link to="/register" state={{from:'/free-trial'}} className="block rounded-lg bg-amber-400 p-3 text-center font-semibold text-black">Create an account</Link><Link to="/login" state={{from:'/free-trial'}} className="block text-amber-300 underline">Already registered? Sign in</Link></div>:<div className="mt-6 space-y-5">
  {busy&&<p role="status" className="text-zinc-300">Checking your secure trial account…</p>}
  {result?.state==='eligible'&&<StreamingCredentialChoiceForm onChoose={choice=>run('start',{credentialChoice:choice as StreamingCredentialChoice})} submitLabel="Activate my 36-hour trial"/>}
  {result?.state==='credentials_ready'&&<><h2 className="text-xl font-semibold text-emerald-300">Your trial is active</h2><p>Expires {result.expiresAt?new Date(result.expiresAt).toLocaleString():''}</p>
   <p className="text-sm text-zinc-300">{result.email==='accepted'?'Confirmation accepted by our email service. Check your inbox.':'Confirmation email is pending. You can still use your streaming login.'}</p>
   <section aria-label="Get the Kristal Streams app" className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4"><h3 className="font-semibold text-white">Start watching</h3><a href={apkPath} download="KristalStreams.apk" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-3 text-center font-semibold text-black hover:bg-amber-300"><Download className="h-5 w-5" aria-hidden="true"/>Download Kristal Streams APK</a><p className="text-sm text-zinc-300">For Android, Fire TV and onn. streaming devices. Already installed? Keep your current app and add the new login.</p><Link to="/support/devices" className="inline-flex min-h-11 items-center text-sm font-medium text-amber-300 underline underline-offset-4">Device setup instructions</Link></section>
   <button disabled={busy} onClick={()=>void run('credentials',{attemptId:result.attemptId})} className="w-full rounded-lg border border-amber-400 p-3 text-amber-300">Load streaming login</button>
   {login&&<div className="space-y-3 rounded-lg border border-zinc-700 p-4"><p className="break-all"><span className="text-zinc-400">User:</span> {login.displayName}</p><p className="break-all"><span className="text-zinc-400">Username:</span> {login.username}</p><p className="break-all"><span className="text-zinc-400">Password:</span> {show?login.password:'••••••••••••'}</p><button type="button" className="text-amber-300 underline" onClick={()=>setShow(v=>!v)}>{show?'Hide password':'Show password'}</button></div>}
   {result.email!=='accepted'&&<button disabled={busy} onClick={()=>void run('notify',{attemptId:result.attemptId})} className="text-sm text-amber-300 underline">Check / retry confirmation email</button>}
   <Link to={UPGRADE_TRIAL_PATH} className="block rounded-xl border border-amber-400/50 px-4 py-3 text-center font-semibold text-amber-300">Request upgrade to a paid plan</Link><p className="text-xs text-zinc-400">Request to keep your current streaming login. Support review is required before payment.</p><Link to="/dashboard" className="block text-amber-300 underline">Account dashboard</Link></>}
  {result?.state==='completion_pending'&&<><p role="status">Your provider line was verified. Account completion is pending; do not create another trial.</p><button disabled={busy} onClick={()=>void run('resume')} className="w-full rounded-lg border border-amber-400 p-3 text-amber-300">Resume verified activation</button></>}
  {result?.state==='reconciliation_required'&&<p role="alert" className="text-amber-200">Activation needs review. No second trial will be submitted. <Link to="/support#contact-section" className="underline">Contact support</Link>.</p>}
  {result?.state==='not_eligible_or_busy'&&<p role="status">Activation could not be completed. Check status before making another attempt.</p>}
  {result?.state==='trial_expired'&&<><p>Your trial period has ended.</p><Link to={UPGRADE_TRIAL_PATH} className="block rounded-xl border border-amber-400/50 px-4 py-3 text-center font-semibold text-amber-300">Request upgrade to a paid plan</Link><p className="text-sm text-zinc-300">Support will review whether the existing login can be retained before taking payment.</p></>}
  {result&& !['eligible','credentials_ready','completion_pending','reconciliation_required','not_eligible_or_busy','trial_expired'].includes(result.state)&&<p className="text-zinc-300">This trial is not currently available for your account.</p>}
  {error&&<div role="alert" className="text-amber-200"><p>{error}</p>{error.startsWith('For your security')&&<Link to="/login" state={{from:'/free-trial'}} className="mt-2 inline-block underline">Sign in again</Link>}</div>}
  <button disabled={busy} onClick={()=>void run('status')} className="text-sm text-zinc-300 underline">Check status</button>
  </div>}
 </section></main>;
}
