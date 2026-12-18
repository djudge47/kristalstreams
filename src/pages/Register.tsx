import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {rememberTrialReturn,clearTrialReturn} from '../lib/trialReturn';
import { EXISTING_CUSTOMER_CONNECT_PATH, EXISTING_CUSTOMERS_PATH, EXISTING_CUSTOMER_LOGIN_PATH, EXISTING_CUSTOMER_VERIFY_PATH, existingCustomerIntent, rememberExistingCustomerReturn, clearExistingCustomerReturn } from '../../_shared/ks-existing-customer-navigation.js';
import { EXISTING_SERVICE_LINK_PATH } from '../../_shared/ks-existing-service-link.js';
import { supabase } from '../lib/supabase';

import {existingLinkAvailable} from '../lib/existingCustomerLinkFlags';

const Register: React.FC = () => {
  const navigate = useNavigate();
  const location=useLocation();
  const trialSignup=import.meta.env.VITE_KS_PUBLIC_TRIAL_UI==='1'&&(location.state as {from?:unknown}|null)?.from==='/free-trial';
  const existingSignup=existingCustomerIntent(location.search,(location.state as {from?:unknown}|null)?.from);
  const signInPath=existingSignup ? EXISTING_CUSTOMER_LOGIN_PATH : '/login';
  const returnState=trialSignup ? {from:'/free-trial'} : existingSignup ? {from:existingLinkAvailable?EXISTING_CUSTOMER_CONNECT_PATH:EXISTING_SERVICE_LINK_PATH} : {};
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setError(null);

    if (password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }

    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if(existingSignup){clearTrialReturn(window.localStorage);rememberExistingCustomerReturn(window.localStorage);}
      else {clearExistingCustomerReturn(window.localStorage);if(trialSignup)rememberTrialReturn(window.localStorage);}
    }catch{/* optional navigation hints */}
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: 'https://www.kristalstream.com/login' },
      });
      if (signUpError) {
        setError('Account creation could not be completed. Check your details or try again later. If you already registered, sign in.');
        return;
      }
      if (data.session) {
        await supabase.auth.signOut({scope:'local'});
        navigate(signInPath, { state: { ...returnState, message: existingSignup ? 'Check your email, then sign in to connect your existing subscription. Keep your current streaming login.' : 'Check your email and sign in to your website account. Registration does not activate streaming service.' } });
      } else {
        navigate(signInPath, { state: { ...returnState, message: existingSignup ? 'If registration was accepted, check your email to confirm the account, then sign in to connect your existing subscription.' : 'If registration was accepted, check your email to confirm the account, then sign in. Registration does not activate streaming service.' } });
      }
    } catch {
      setError('Registration outcome could not be confirmed. Check your inbox before trying again.');
    } finally { setLoading(false); }

  };

  return (
    <div className="min-h-screen py-12 container-padding">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-3xl font-bold text-white">{existingSignup ? "Create your website account" : "Create Account"}</h1>
        <div className="rounded-xl border border-gray-800 bg-dark-100 p-8">
          <form onSubmit={handleSubmit} className="space-y-6"><p className="text-sm text-gray-300">{trialSignup?'Create your website account and confirm your email. Open the confirmation in this browser, sign in, then choose your streaming username and password. No payment required.':existingSignup?'Create a website account using your email and a new website password. Confirm your email in this same browser, then sign in to connect your existing subscription. No download or payment required.':'Create a website account only. Streaming service and payments are separate. Open your confirmation email in this same browser.'}</p>
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-gray-300">Email Address</label>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-2 text-white focus:border-primary focus:outline-none" required />
            </div>
            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-medium text-gray-300">Password</label>
              <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-2 text-white focus:border-primary focus:outline-none" required />
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-gray-300">Confirm Password</label>
              <input id="confirm-password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-2 text-white focus:border-primary focus:outline-none" required />
            </div>
            {error && <div className="rounded-lg border border-red-500/40 bg-red-900/20 p-4 text-sm text-red-300">{error}</div>}
            <button type="submit" disabled={loading} className="w-full btn-primary">{loading ? 'Creating account...' : 'Create Account'}</button>
            <p className="text-center text-sm text-gray-400">Did not receive your confirmation? <Link to={existingSignup ? EXISTING_CUSTOMER_VERIFY_PATH : "/verify-email"} className="text-primary hover:underline">Resend verification email</Link></p>
            <p className="text-center text-sm text-gray-400">Already have an account? <Link to={signInPath} state={returnState} className="text-primary hover:underline">Log in</Link></p>
            {!existingSignup && !trialSignup && <Link to={EXISTING_CUSTOMERS_PATH} className="flex min-h-12 items-center justify-center rounded-xl border border-gray-600 px-4 text-center font-semibold text-white hover:border-primary">Existing streaming customer? Connect your service</Link>}
          </form>
        </div>
      </div>
    </div>
  );
};

export default Register;


