import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, ShieldCheck, Monitor, ArrowRight, Mail } from 'lucide-react';

// This rehearsal is deliberately isolated from Auth, CRM, email, and XUI.
// There is no provider call, password capture, or live trial activation.
export default function TrialSignupPreview() {
  const [step, setStep] = useState<'signup' | 'verify' | 'complete'>('signup');
  const goNext = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStep('verify');
  };
  return <div className="min-h-screen bg-dark-300 px-4 py-14 sm:py-20">
    <div className="mx-auto max-w-5xl">
      <div className="mb-7 rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-sm text-amber-100" role="note">
        <strong>Trial workflow preview.</strong> This is a sample account. No real account, email, payment or streaming line will be created. Live activation is not connected yet.
      </div>
      <div className="grid overflow-hidden rounded-3xl border border-gray-700 bg-dark-100 shadow-2xl md:grid-cols-[.85fr_1.15fr]">
        <section className="flex flex-col justify-center border-b border-gray-700 bg-gradient-to-br from-red-950/60 via-dark-100 to-dark-200 p-7 sm:p-10 md:border-b-0 md:border-r">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-red-300">Kristal Streams</p>
          <h1 className="mb-4 text-4xl font-bold text-white sm:text-5xl">Start your free trial</h1>
          <p className="mb-8 text-gray-300">Try the service before choosing a subscription. Start directly on the website, with no manual request to the administrator.</p>
          <ul className="space-y-5 text-gray-100">
            <li className="flex items-center gap-3"><Clock className="text-red-300" aria-hidden="true" />36 hours from activation</li>
            <li className="flex items-center gap-3"><Monitor className="text-red-300" aria-hidden="true" />1 streaming connection</li>
            <li className="flex items-center gap-3"><ShieldCheck className="text-red-300" aria-hidden="true" />No credit card required</li>
          </ul>
        </section>
        <section className="p-7 sm:p-10">
          {step === 'signup' && <>
            <h2 className="text-2xl font-bold text-white">Create your trial account</h2>
            <p className="mt-2 text-sm text-gray-400">Use the sample account below to review the signup experience.</p>
            <form className="mt-6 space-y-5" onSubmit={goNext}>
              <div><label htmlFor="trial-name" className="mb-2 block text-sm font-medium text-gray-300">Full name</label><input id="trial-name" type="text" value="Sample Customer" readOnly className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-3 text-white"/></div>
              <div><label htmlFor="trial-email" className="mb-2 block text-sm font-medium text-gray-300">Email address</label><input id="trial-email" type="email" value="trial@example.invalid" readOnly className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-3 text-white"/></div>
              <div><label htmlFor="trial-password" className="mb-2 block text-sm font-medium text-gray-300">Website password</label><input id="trial-password" type="password" value="sample-password" readOnly className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-3 text-white"/></div>
              <button className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-white hover:bg-red-700" type="submit">Start sample 36-hour trial <ArrowRight size={18} aria-hidden="true"/></button>
            </form>
            <p className="mt-4 text-center text-sm text-gray-400">Already have a website account? <Link to="/login" state={{from:'/free-trial'}} className="text-red-300 underline">Sign in</Link></p>
          </>}
          {step === 'verify' && <div className="space-y-5">
            <Mail className="h-12 w-12 text-red-300" aria-hidden="true"/>
            <h2 className="text-2xl font-bold text-white">Verify your email</h2>
            <p className="text-gray-300">A real customer would confirm their email before activation. In this rehearsal, no email is sent.</p>
            <button type="button" onClick={()=>setStep('complete')} className="min-h-12 w-full rounded-xl bg-primary px-4 py-3 font-semibold text-white hover:bg-red-700">Simulate email verification</button>
            <button type="button" onClick={()=>setStep('signup')} className="text-sm text-gray-300 underline">Back to signup</button>
          </div>}
          {step === 'complete' && <div className="space-y-5" role="status">
            <CheckCircle2 className="h-12 w-12 text-emerald-300" aria-hidden="true"/>
            <h2 className="text-2xl font-bold text-white">Trial workflow rehearsal complete</h2>
            <p className="text-gray-300">After real provider verification, customers will receive their streaming login and setup instructions in their account automatically, with no administrator sending them manually.</p>
            <div className="rounded-xl border border-gray-700 bg-dark-200 p-4 text-sm text-gray-200"><strong>Sample outcome</strong><p className="mt-2">Duration: 36 hours · Connections: 1</p><p className="mt-2 text-amber-200">No real streaming login was issued and no countdown has started.</p></div>
            <div className="flex flex-wrap gap-3"><Link to="/support/devices" className="rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-white">View device setup</Link><button type="button" onClick={()=>setStep('signup')} className="rounded-lg border border-gray-600 px-4 py-3 text-sm font-semibold text-white">Restart rehearsal</button></div>
          </div>}
        </section>
      </div>
      <p className="mt-6 text-center text-sm text-gray-400"><Link to="/pricing" className="text-red-300 underline">Explore subscription plans</Link></p>
    </div>
  </div>;
}
