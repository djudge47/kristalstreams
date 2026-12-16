import React from 'react';
import { Link } from 'react-router-dom';
import { Mail, MessageSquare, ArrowRight } from 'lucide-react';
import { CONTACT_EMAIL_LINK, SUPPORT_ADDRESS } from '../lib/mail-intake';

interface ContactFormProps {
  onSuccess?: () => void;
  onError?: (error: string) => void;
}

const ContactForm: React.FC<ContactFormProps> = () => (
  <div className="grid gap-4 sm:grid-cols-2">
    <section className="rounded-xl border border-gray-700 bg-dark-200 p-5 flex flex-col gap-3">
      <MessageSquare className="w-6 h-6 text-primary" aria-hidden="true" />
      <h3 className="text-lg font-semibold text-white">Send a support ticket</h3>
      <p className="text-sm leading-6 text-gray-300 flex-1">Sign in to your website account to send a message, track its progress and view replies.</p>
      <Link to="/client/support/new" className="min-h-12 rounded-lg bg-primary px-4 py-3 text-white font-semibold flex items-center justify-center gap-2 hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
        Create Support Ticket <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </Link>
      <Link to="/client/support" className="text-sm underline underline-offset-4 text-gray-300 text-center">View existing tickets</Link>
    </section>
    <section className="rounded-xl border border-gray-700 bg-dark-200 p-5 flex flex-col gap-3">
      <Mail className="w-6 h-6 text-primary" aria-hidden="true" />
      <h3 className="text-lg font-semibold text-white">Email us directly</h3>
      <p className="text-sm leading-6 text-gray-300 flex-1">No website account needed. Open your email app, write your message and select Send there.</p>
      <a href={CONTACT_EMAIL_LINK} className="min-h-12 rounded-lg border border-primary px-4 py-3 text-primary font-semibold flex items-center justify-center gap-2 hover:bg-primary hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
        Open Email App <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </a>
      <a href={'mailto:' + SUPPORT_ADDRESS} className="break-all text-sm text-gray-300 text-center underline underline-offset-4">{SUPPORT_ADDRESS}</a>
    </section>
  </div>
);

export default ContactForm;
