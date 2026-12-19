import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { hasSupabaseConfig, supabase } from '../lib/supabase';
import {pendingTrialReturn,clearTrialReturn} from '../lib/trialReturn';
import { loginDestination } from '../lib/loginDestination';
import { EXISTING_CUSTOMERS_PATH, EXISTING_CUSTOMER_REGISTER_PATH, EXISTING_CUSTOMER_VERIFY_PATH, existingCustomerIntent, pendingExistingCustomerReturn, clearExistingCustomerReturn, loginContinuation } from '../../_shared/ks-existing-customer-navigation.js';

import {existingLinkAvailable} from '../lib/existingCustomerLinkFlags';
import {checkExistingLink} from '../lib/existingLinkState';
import {existingLinkDestination} from '../../_shared/ks-existing-link-state.js';
import {EXISTING_SERVICE_LINK_PATH} from '../../_shared/ks-existing-service-link.js';

const Login: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: unknown } | null)?.from;
  const existingFlow = existingCustomerIntent(location.search, from);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>((location.state as { message?: string } | null)?.message || null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (!hasSupabaseConfig) {
      setError('Account sign-in is unavailable on this preview. Please contact support.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(signInError.message === 'Invalid login credentials' ? 'Invalid email or password.' : signInError.message);
        return;
      }
      if (!data.session) {
        setError('Sign-in did not complete. Please try again.');
        return;
      }
      // A confirmed account may not yet have a recovered website profile. Create only
      // its own inactive profile, with database defaults and ownership checks.
      const verified = await supabase.auth.getUser();
      const owner = verified.data.user;
      if (verified.error || !owner?.email_confirmed_at || owner.is_anonymous || owner.id !== data.session.user.id || !owner.email) {
        setError('Confirm your website email before continuing.');
        return;
      }
      const existing = await supabase.from('profiles').select('id').eq('id',owner.id).maybeSingle();
      if (existing.error) { setError('Website profile could not be checked. Please try again.'); return; }
      if (!existing.data) {
        const created = await supabase.from('profiles').insert({id:owner.id,email:owner.email});
        if (created.error) { setError('Website profile could not be created. Please contact support.'); return; }
      }
      let trialReturn=false, existingReturn=false;
      try {
        existingReturn=pendingExistingCustomerReturn(window.localStorage);
        if(import.meta.env.VITE_KS_PUBLIC_TRIAL_UI==='1')trialReturn=pendingTrialReturn(window.localStorage);
        clearExistingCustomerReturn(window.localStorage);
        if(import.meta.env.VITE_KS_PUBLIC_TRIAL_UI==='1')clearTrialReturn(window.localStorage);
      } catch { /* optional navigation hints */ }
      let destination=loginDestination(loginContinuation(from,location.search,existingReturn,trialReturn,existingLinkAvailable));
      if(existingLinkAvailable&&destination===EXISTING_SERVICE_LINK_PATH) destination='/existing-customers/connect';
      if (destination==='/existing-customers/connect') {
        const controller=new AbortController();
        // If the read is temporarily unavailable, use the normal dashboard;
        // never assume an existing account must link again.
        let timer:number|undefined;
        try {
          const state=await Promise.race([checkExistingLink(owner.id,controller.signal),new Promise<'unavailable'>(resolve=>{
            timer=window.setTimeout(()=>{controller.abort();resolve('unavailable');},10000);
          })]);
          destination=existingLinkDestination(state);
        }finally{window.clearTimeout(timer);controller.abort();}
      }
      navigate(destination, { replace: true });
    } catch {
      setError('Could not connect to account sign-in. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen py-12 container-padding">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-3xl font-bold text-white">{existingFlow ? "Sign in to your website account" : "Welcome Back"}</h1>
        <div className="rounded-xl border border-gray-800 bg-dark-100 p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            {existingFlow && <p className="text-base leading-relaxed text-gray-300">{existingLinkAvailable ? "Use your website email and password. If your subscription is already connected, you will go straight to your dashboard. Otherwise, verify your streaming login once. No app download required." : "Use your website email and password. No app download required."}</p>}
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-gray-300">Email Address</label>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-2 text-white focus:border-primary focus:outline-none" required />
            </div>
            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-medium text-gray-300">Password</label>
              <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-2 text-white focus:border-primary focus:outline-none" required />
            </div>
            {notice && <div className="rounded-lg border border-green-500/40 bg-green-900/20 p-4 text-sm text-green-300">{notice}</div>}
            {error && <div className="rounded-lg border border-red-500/40 bg-red-900/20 p-4 text-sm text-red-300">{error}</div>}
            <button type="submit" disabled={loading} className="w-full btn-primary">{loading ? 'Signing in...' : 'Sign In'}</button>
            <div className="flex flex-wrap items-center justify-between gap-2"><Link to="/forgot-password" className="inline-flex min-h-12 items-center text-sm text-primary hover:underline">Forgot your password?</Link><Link to={existingFlow ? EXISTING_CUSTOMER_VERIFY_PATH : "/verify-email"} className="inline-flex min-h-12 items-center text-sm text-primary hover:underline">Resend verification email</Link></div>
            <p className="text-center text-sm text-gray-400">Don't have an account? <Link to={existingFlow ? EXISTING_CUSTOMER_REGISTER_PATH : "/register"} state={from==='/free-trial'?{from:'/free-trial'}:undefined} className="text-primary hover:underline">Sign up here</Link></p>
            {!existingFlow && <Link to={EXISTING_CUSTOMERS_PATH} className="flex min-h-12 items-center justify-center rounded-xl border border-gray-600 px-4 text-center font-semibold text-white hover:border-primary">Existing streaming customer? Connect your service</Link>}
          </form>
        </div>
      </div>
    </div>
  );
};

export default Login;



