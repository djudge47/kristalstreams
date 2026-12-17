import {useState} from 'react';
import {CheckCircle2} from 'lucide-react';
import StreamingCredentialChoiceForm from '../components/StreamingCredentialChoiceForm';

// This isolated review page never reads auth, sends a request, stores credentials
// or creates an account. The route is built only for the exact review branch.
export default function StreamingCredentialPreview(){
 const [selection,setSelection]=useState<'custom'|'generated'|null>(null);
 return <main className="min-h-screen bg-black px-4 pb-16 pt-24 text-white sm:pt-28"><section className="mx-auto max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-xl sm:p-9">
  <div className="mb-6 border-b border-zinc-800 pb-6"><h1 className="text-2xl font-bold text-amber-300 sm:text-3xl">Create your streaming login</h1><p className="mt-2 text-sm leading-relaxed text-zinc-300">36-hour free trial · One streaming connection · No payment</p><p role="note" className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3 text-sm leading-relaxed text-amber-200">Preview only. Use sample details, not a real password. No trial or account will be created.</p></div>
  {selection?<div className="space-y-4" role="status"><CheckCircle2 size={36} className="text-emerald-400" aria-hidden="true"/><h2 className="text-xl font-semibold text-white">{selection==='custom'?'Your custom login is ready for review':'Automatic login selected'}</h2><p className="text-sm leading-relaxed text-zinc-300">The live setup will verify your email, check eligibility and activate your streaming service. This preview did not send or save credentials.</p><button type="button" onClick={()=>setSelection(null)} className="w-full rounded-xl border border-amber-400 p-3 font-semibold text-amber-300 hover:bg-amber-400/5">Try another option</button></div>:<StreamingCredentialChoiceForm onChoose={choice=>setSelection(choice.mode)} submitLabel="Continue"/>}
 </section></main>;
}
