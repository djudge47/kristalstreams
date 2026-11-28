import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle, Loader, AlertCircle } from 'lucide-react';
import { callRecoveryCheckout } from '../lib/stripe';
import { paymentConfirmationView } from '../../_shared/ks-payment-confirmation-view.js';
import type { PaymentConfirmationView } from '../../_shared/ks-payment-confirmation-view.js';
import { completeCheckoutAttempt } from '../lib/checkoutAttempt';

const PaymentSuccess: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const [status, setStatus] = useState<'checking' | 'error' | PaymentConfirmationView['kind']>('checking');
  const [title, setTitle] = useState('Verifying payment');
  const [message, setMessage] = useState('Checking your payment with Stripe...');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let redirect: number | undefined;
    const confirm = async () => {
      setStatus('checking');
      setTitle('Verifying payment');
      setMessage('Checking your payment with Stripe...');
      try {
        if(sessionId&&!/^cs_test_[A-Za-z0-9]+$/.test(sessionId))throw new Error('Invalid sandbox payment reference. Do not pay again.');
        const payload=await callRecoveryCheckout(sessionId?{action:'verify',sessionId}:{action:'verify'});
        if(controller.signal.aborted)return;
        if(payload.test_mode!==true||payload.payment_recorded!==true||payload.provider_activated!==false||payload.activated!==false||!/^cs_test_[A-Za-z0-9]+$/.test(payload.receipt_reference||'')||(sessionId&&payload.receipt_reference!==sessionId))throw new Error('Payment verification needs review. Do not pay again.');
        const view=paymentConfirmationView(payload,payload.receipt_reference);
        try{completeCheckoutAttempt(window.sessionStorage,payload.receipt_reference);}catch{}
        setStatus(view.kind);
        setTitle(view.title);
        setMessage(view.message);
        if (view.kind === 'pending' && payload.test_mode === false && payload.activated === true) {
          redirect = window.setTimeout(() => navigate('/dashboard?payment=success', { replace: true }), 1200);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setStatus('error');
        setTitle('Verification needs attention');
        setMessage(error instanceof Error ? error.message : 'Unable to verify payment. Please contact support.');
      }
    };
    void confirm();
    return () => { controller.abort(); if (redirect !== undefined) window.clearTimeout(redirect); };
  }, [navigate, sessionId, attempt]);

  return (
    <div className="min-h-screen bg-dark-300 px-4 py-24 text-white">
      <div className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-dark-100 p-8 text-center shadow-2xl shadow-black/40" role="status" aria-live="polite">
        {status === 'checking' ? <Loader className="mx-auto mb-6 h-14 w-14 animate-spin text-primary" /> :
          status === 'error' ? <AlertCircle className="mx-auto mb-6 h-14 w-14 text-red-500" /> :
          status === 'review' || status === 'expired' ? <AlertCircle className="mx-auto mb-6 h-14 w-14 text-amber-400" /> :
          <CheckCircle className="mx-auto mb-6 h-14 w-14 text-green-500" />}
        <h1 className="mb-4 text-3xl font-bold">
          {title}
        </h1>
        <p className="mb-8 text-gray-300">{message}</p>
        {status === 'error' && <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button onClick={() => setAttempt(value => value + 1)} className="rounded-lg bg-primary px-6 py-3 font-medium text-white hover:bg-red-700">Check Again</button>
          <button onClick={() => navigate('/support')} className="rounded-lg bg-white/10 px-6 py-3 font-medium text-white hover:bg-white/15">Contact Support</button>
        </div>}
        {status !== 'checking' && status !== 'error' && <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button onClick={() => navigate('/client/subscription')} className="rounded-lg bg-primary px-6 py-3 font-medium text-white hover:bg-red-700">View Payment History</button>
          {(status === 'review' || status === 'expired') && <button onClick={() => navigate('/support')} className="rounded-lg bg-white/10 px-6 py-3 font-medium text-white hover:bg-white/15">Contact Support</button>}
        </div>}
      </div>
    </div>
  );
};

export default PaymentSuccess;
