import React, { memo } from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { NEWSLETTER_REQUEST_PATH, NEWSLETTER_EMAIL_LINK } from '../lib/mail-intake';

interface NewsletterSignupProps {
  title?: string;
  description?: string;
  placeholder?: string;
  className?: string;
  compact?: boolean;
}

const NewsletterSignup: React.FC<NewsletterSignupProps> = memo(({
  title = 'Stay Updated',
  description = 'Get the latest news and updates from Kristal Streams',
  className = '',
  compact = false
}) => (
  <section className={compact ? className : 'bg-dark-100 rounded-xl p-6 sm:p-8 border border-gray-800 ' + className}>
    {!compact && <div className="flex items-start mb-4 gap-3">
      <Mail className="text-primary w-6 h-6 shrink-0" aria-hidden="true" />
      <div><h3 className="text-xl font-semibold text-white">{title}</h3><p className="text-gray-400 text-sm mt-1">{description}</p></div>
    </div>}
    <p className="text-sm leading-6 text-gray-300 mb-3">Request updates through your verified website account, or email us directly. Requests are reviewed by support; this does not automatically subscribe you.</p>
    <div className="flex flex-wrap items-center gap-3">
      <Link to={NEWSLETTER_REQUEST_PATH} className="min-h-12 inline-flex items-center justify-center rounded-lg bg-primary hover:bg-red-700 text-white px-4 py-3 font-semibold text-sm">Request Updates</Link>
      <a href={NEWSLETTER_EMAIL_LINK} className="min-h-12 inline-flex items-center text-sm font-medium text-gray-300 underline underline-offset-4">Request by email</a>
    </div>
  </section>
));

NewsletterSignup.displayName = 'NewsletterSignup';
export default NewsletterSignup;
