import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { clearTrialReturn } from '../lib/trialReturn';
import { EXISTING_CUSTOMER_LOGIN_PATH, existingCustomerIntent, rememberExistingCustomerReturn } from '../../_shared/ks-existing-customer-navigation.js';
import { hasSupabaseConfig, supabase } from '../lib/supabase';

const VerifyEmail: React.FC = () => {
  const {search} = useLocation();
  const existingFlow=existingCustomerIntent(search);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const inFlight = useRef(false);

  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown(n => Math.max(0, n - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current || cooldown > 0) return;
    if (!hasSupabaseConfig) {
      setFeedback({ message: 'Email verification is unavailable here. Please contact support.', error: true });
      return;
    }
    inFlight.current = true;
    setLoading(true);
    setFeedback(null);
    setCooldown(60);
    if(existingFlow)try{clearTrialReturn(window.localStorage);rememberExistingCustomerReturn(window.localStorage);}catch{/* optional navigation hint */}
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: 'https://www.kristalstream.com/login' },
      });
      if (error) {
        setFeedback({ message: error.status === 429
          ? 'Please wait before requesting another verification email.'
          : 'The verification request could not be completed. Please wait and try again, or contact support.', error: true });
      } else {
        setFeedback({ message: 'Verification request accepted. If your account needs confirmation, check your inbox and spam folder for the verification email. Delivery may take a few minutes.', error: false });
      }
    } catch {
      setFeedback({ message: 'The verification request could not be confirmed. Check your inbox before trying again.', error: true });
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen py-12 container-padding">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-3xl font-bold text-white">Verify your email</h1>
        <div className="rounded-xl border border-gray-800 bg-dark-100 p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            <p className="text-sm text-gray-300">Already registered? Request a new confirmation email without creating another account.</p>
            <div>
              <label htmlFor="verification-email" className="mb-2 block text-sm font-medium text-gray-300">Email Address</label>
              <input id="verification-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="w-full rounded-lg border border-gray-700 bg-dark-200 px-4 py-2 text-white focus:border-primary focus:outline-none" required maxLength={254} />
            </div>
            {feedback && <div role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'rounded-lg border border-red-500/40 bg-red-900/20 p-4 text-sm text-red-300' : 'rounded-lg border border-green-500/40 bg-green-900/20 p-4 text-sm text-green-300'}>{feedback.message}</div>}
            <button type="submit" disabled={loading || cooldown > 0} className="w-full btn-primary">{loading ? 'Sending request…' : cooldown > 0 ? `Try again in ${cooldown}s` : 'Resend verification email'}</button>
            <p className="text-center text-sm text-gray-400"><Link to={existingFlow ? EXISTING_CUSTOMER_LOGIN_PATH : "/login"} className="text-primary hover:underline">Back to sign in</Link></p>
          </form>
        </div>
      </div>
    </div>
  );
};

export default VerifyEmail;
