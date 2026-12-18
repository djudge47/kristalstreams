import {useState,type FormEvent} from 'react';
import {Eye,EyeOff,KeyRound,ShieldCheck} from 'lucide-react';
import {parseStreamingCredentialChoice,type StreamingCredentialChoice} from '../../_shared/ks-streaming-credential-choice.js';

import {parsePaidStreamingCredentialChoice} from '../../_shared/ks-paid-choice-login.js';

type Props={paid?:boolean;disabled?:boolean;onChoose:(choice:StreamingCredentialChoice)=>void|Promise<void>;submitLabel?:string};
export default function StreamingCredentialChoiceForm({onChoose,submitLabel='Continue',paid=false,disabled=false}:Props){
 const [mode,setMode]=useState<'custom'|'generated'>('custom');
 const [displayName,setDisplayName]=useState('');
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState('');
 const [visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const clearSecrets=()=>{setPassword('');setConfirm('');setVisible(false);};
 const changeMode=(next:'custom'|'generated')=>{setMode(next);setError('');clearSecrets();};
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(busy||disabled)return;setError('');
  const parsed=(paid?parsePaidStreamingCredentialChoice:parseStreamingCredentialChoice)(mode==='custom'?{mode,displayName,username,password}:{mode,displayName});
  if(!parsed.ok){setError(parsed.reason==='display_name_invalid'?'Enter a User display name of 1–40 characters, using letters, numbers, spaces or simple punctuation.':parsed.reason==='username_invalid'?(paid?'Choose 8–32 letters, numbers or underscores, starting with a letter or number. Usernames beginning with kst_ or ks_ are reserved.':'Choose 8–32 letters, numbers or underscores, starting with a letter or number. Usernames beginning with kst_ are reserved.'):'Choose 12–64 letters and numbers, including at least one letter and one number. Do not reuse the username.');return;}
  if(mode==='custom'&&password!==confirm){setError('The passwords do not match.');return;}
  setBusy(true);
  try{await onChoose(parsed.choice);}
  catch{setError('Your selection could not be completed. Check the activation status before trying again.');}
  finally{clearSecrets();setBusy(false);}
 };
 const field='w-full rounded-lg border border-zinc-700 bg-black px-4 py-3 text-white placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400';
 return <form method="post" onSubmit={submit} className="space-y-6" aria-label="Streaming credentials">
  <fieldset disabled={busy||disabled} className="space-y-3">
   <legend className="mb-2 text-sm font-semibold text-zinc-300">How would you like to sign in to the app?</legend>
   <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${mode==='custom'?'border-amber-400/70 bg-amber-400/5':'border-zinc-800 bg-black'}`}>
    <input type="radio" name="credential-mode" checked={mode==='custom'} onChange={()=>changeMode('custom')} className="mt-1 accent-amber-400"/>
    <span className="flex-1"><span className="block font-semibold text-white">Choose my own login</span><span className="mt-1 block text-sm text-zinc-400">Use a memorable username and a separate streaming password.</span></span><KeyRound size={20} aria-hidden="true" className="text-amber-300"/>
   </label>
   <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${mode==='generated'?'border-amber-400/70 bg-amber-400/5':'border-zinc-800 bg-black'}`}>
    <input type="radio" name="credential-mode" checked={mode==='generated'} onChange={()=>changeMode('generated')} className="mt-1 accent-amber-400"/>
    <span className="flex-1"><span className="block font-semibold text-white">Generate a secure login for me</span><span className="mt-1 block text-sm text-zinc-400">Kristal Streams will assign your streaming username and password.</span></span><ShieldCheck size={21} aria-hidden="true" className="text-amber-300"/>
   </label>
  </fieldset>
  <div className="space-y-2"><label htmlFor="ks-streaming-display-name" className="block text-sm font-semibold">User <span className="font-normal text-zinc-400">(display name)</span></label><input id="ks-streaming-display-name" value={displayName} onChange={e=>setDisplayName(e.target.value)} autoComplete="off" maxLength={80} disabled={busy||disabled} className={field} placeholder="e.g. Family Room or Donald" aria-describedby="ks-streaming-display-help" required/><p id="ks-streaming-display-help" className="text-xs leading-relaxed text-zinc-400">This is the name shown in your Kristal Streams app. It does not need to be unique and is not your streaming username.</p></div>
  {mode==='custom'&&<fieldset disabled={busy||disabled} className="space-y-4">
   <div className="space-y-2"><label htmlFor="ks-streaming-username" className="block text-sm font-semibold">Streaming username</label><input id="ks-streaming-username" autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={e=>setUsername(e.target.value)} maxLength={32} className={field} placeholder="e.g. MyStreaming2026" aria-describedby="ks-streaming-user-help" required/><p id="ks-streaming-user-help" className="text-xs leading-relaxed text-zinc-400">8–32 letters, numbers or underscores. Case-sensitive; availability is confirmed at activation.</p></div>
   <div className="space-y-2"><label htmlFor="ks-streaming-password" className="block text-sm font-semibold">Streaming password</label><div className="relative"><input id="ks-streaming-password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} type={visible?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} maxLength={64} className={field+' pr-12'} placeholder="Enter a unique streaming password" aria-describedby="ks-streaming-password-help" required/><button type="button" onClick={()=>setVisible(v=>!v)} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-zinc-400 hover:text-white" aria-label={visible?'Hide streaming password':'Show streaming password'}>{visible?<EyeOff size={19}/>:<Eye size={19}/>}</button></div><p id="ks-streaming-password-help" className="text-xs leading-relaxed text-zinc-400">12–64 characters, with letters and numbers. Do not reuse your website password.</p></div>
   <div className="space-y-2"><label htmlFor="ks-streaming-confirm" className="block text-sm font-semibold">Confirm streaming password</label><input id="ks-streaming-confirm" autoComplete="new-password" autoCapitalize="none" spellCheck={false} type={visible?'text':'password'} value={confirm} onChange={e=>setConfirm(e.target.value)} maxLength={64} className={field} placeholder="Re-enter your password" required/></div>
  </fieldset>}
  {error&&<p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">{error}</p>}
  {paid&&mode==='custom'&&<p className="text-sm text-zinc-400">Username availability cannot be checked before payment. If the name is unavailable during activation, do not purchase again; check your order status.</p>}
  <button type="submit" disabled={busy||disabled} className="w-full rounded-xl bg-amber-400 px-5 py-3.5 font-bold text-black transition-colors hover:bg-amber-300 disabled:opacity-50">{busy?'Checking…':submitLabel}</button>
 </form>;
}

