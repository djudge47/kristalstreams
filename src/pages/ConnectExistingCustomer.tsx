import {Link,Navigate} from 'react-router-dom';
import {existingLinkPreview} from '../lib/existingCustomerLinkFlags';
import ExistingSubscriptionVerification from '../components/ExistingSubscriptionVerification';

export default function ConnectExistingCustomer(){
 if(!existingLinkPreview)return <Navigate to="/dashboard" replace/>;
 return <div className="min-h-screen bg-black px-4 py-12 sm:py-20 text-white">
   <section className="mx-auto max-w-2xl rounded-2xl border border-gray-700 bg-dark-100 p-6 sm:p-10">
     <Link to="/existing-customers" className="text-sm text-primary underline">Back to existing customers</Link>
     <h1 className="mt-4 text-3xl font-bold sm:text-4xl">Connect your existing subscription</h1>
     <p className="mt-4 text-lg text-gray-200">Verify your current streaming login and connect your subscription to the website automatically.</p>
     <p className="mt-5 rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-4 text-emerald-200">No new payment, trial, download or change to your streaming login.</p>
     <ExistingSubscriptionVerification accountId="fixture" preview/>
   </section>
 </div>;
}
