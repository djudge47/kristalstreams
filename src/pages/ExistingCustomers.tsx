import { Link } from 'react-router-dom';
import { useVerifiedWebsiteAccount } from '../lib/useVerifiedWebsiteAccount';
import { EXISTING_SERVICE_LINK_PATH } from '../../_shared/ks-existing-service-link.js';
import { EXISTING_CUSTOMER_CONNECT_PATH, EXISTING_CUSTOMER_LOGIN_PATH, EXISTING_CUSTOMER_REGISTER_PATH, EXISTING_CUSTOMER_VERIFY_PATH } from '../../_shared/ks-existing-customer-navigation.js';

import {existingLinkAvailable,existingLinkPreview} from '../lib/existingCustomerLinkFlags';

const primary = 'inline-flex min-h-14 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-semibold text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
const secondary = 'inline-flex min-h-14 items-center justify-center rounded-xl border border-gray-600 px-6 py-3 text-base font-semibold text-white hover:border-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export default function ExistingCustomers() {
  const account = useVerifiedWebsiteAccount();
  return <div className="min-h-screen bg-black px-4 py-12 sm:py-20">
    <section aria-labelledby="existing-customers-heading" className="mx-auto max-w-2xl rounded-2xl border border-gray-700 bg-dark-100 p-6 sm:p-10">
      <h1 id="existing-customers-heading" className="text-3xl font-bold text-white sm:text-4xl">Existing customers</h1>
      <p className="mt-4 text-lg leading-relaxed text-gray-200">Already using Kristal Streams on your TV, Firestick, ONN or phone? Create a website account and connect your current streaming subscription.</p>
      <p className="mt-5 rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-4 text-base leading-relaxed text-emerald-200">Keep your current app, streaming username and password. No download, new trial or payment is needed to connect your subscription.</p>
      <ol className="mt-6 list-decimal space-y-3 pl-6 text-base leading-relaxed text-gray-200">
        <li>Create your website account and confirm your email.</li>
        <li>{existingLinkAvailable? "Sign in. If your subscription is already connected, go directly to your dashboard. Otherwise, enter your streaming login once.":"Sign in to your website account."}</li>
        <li>{existingLinkAvailable?"Verify your current streaming login and connect your subscription automatically.":"Support verifies ownership and links your subscription so you can see it on your dashboard."}</li>
      </ol>
      <div className="mt-8 grid gap-3">
        {existingLinkPreview ? <Link to={EXISTING_CUSTOMER_CONNECT_PATH} className={primary}>Try automatic connection (demo)</Link> : account.status === 'ready' ? <Link to={existingLinkAvailable?EXISTING_CUSTOMER_CONNECT_PATH:EXISTING_SERVICE_LINK_PATH} className={primary}>Continue to my account</Link>
          : account.status === 'unconfirmed' ? <><Link to={EXISTING_CUSTOMER_VERIFY_PATH} className={primary}>Confirm my email</Link><Link to={EXISTING_CUSTOMER_LOGIN_PATH} className={secondary}>Sign in after verification</Link></>
          : account.status === 'loading' ? <p role="status" className="text-gray-200">Checking your website account…</p>
          : account.status === 'unavailable' ? <><p role="alert" className="text-amber-200">Your account could not be checked. Try again or sign in.</p><button type="button" onClick={() => void account.retry()} className={secondary}>Try again</button><Link to={EXISTING_CUSTOMER_LOGIN_PATH} className={primary}>Sign in</Link></>
          : <><Link to={EXISTING_CUSTOMER_REGISTER_PATH} className={primary}>Create my website account</Link><Link to={EXISTING_CUSTOMER_LOGIN_PATH} className={secondary}>Already registered? Sign in</Link></>}
      </div>
      <p className="mt-6 text-sm leading-relaxed text-gray-300">Never enter your streaming password or verification code in a support request. <Link to="/support" className="font-semibold text-primary underline">Need help?</Link></p>
    </section>
  </div>;
}


