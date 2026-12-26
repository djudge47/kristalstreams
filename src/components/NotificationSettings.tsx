import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';

type BrowserPermission = NotificationPermission | 'unsupported';
const readPermission = (): BrowserPermission => (
  typeof window !== 'undefined' && window.isSecureContext && 'Notification' in window
    ? window.Notification.permission
    : 'unsupported'
);

export default function NotificationSettings() {
  const [permission, setPermission] = useState<BrowserPermission | null>(null);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const refresh = () => setPermission(readPermission());
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const checkPermission = async () => {
    const current = readPermission();
    setPermission(current);
    setFeedback('');
    if (current === 'default') {
      setChecking(true);
      try {
        const result = await window.Notification.requestPermission();
        setPermission(result);
        setFeedback(result === 'granted' ? 'Permission allowed.' : result === 'denied' ? 'Permission blocked. Change it in your browser site settings.' : 'No permission was granted. You can try again.');
      } catch {
        setPermission(readPermission());
        setFeedback('Your browser could not open the permission prompt. Check its site settings.');
      } finally {
        setChecking(false);
      }
    } else {
      setFeedback(current === 'unsupported' ? 'Permission could not be checked on this browser.' : 'Browser permission checked.');
    }
  };

  const description = permission === null ? 'Checking browser permission…' : permission === 'unsupported' ? 'Browser notifications are unavailable on this device.' : permission === 'granted' ? 'This browser allows notifications for this site.' : permission === 'denied' ? 'This browser blocks notifications for this site.' : 'This browser has not granted notification permission.';
  return (
    <section aria-labelledby="notification-settings-heading" className="rounded-xl border border-gray-800 bg-dark-100 p-6 sm:p-8">
      <div className="mb-3 flex items-center gap-3"><Bell className="h-6 w-6 text-primary" aria-hidden="true" /><h2 id="notification-settings-heading" className="text-xl font-semibold text-white">Browser Notifications</h2></div>
      <p className="mb-3 text-sm text-gray-300">Automatic website push alerts are not currently available. Browser permission alone does not enable account, support or event alerts.</p>
      <p role="status" className="text-sm text-gray-400">{description}{feedback && <span className="mt-2 block text-gray-300">{feedback}</span>}</p>
      {permission === 'denied' && <p className="mt-2 text-sm text-gray-300">Open this site’s permissions from the icon beside the address bar, allow notifications, then return here and check again.</p>}
      <div className="mt-4 flex flex-wrap gap-5 text-sm">
        <button type="button" onClick={() => void checkPermission()} disabled={checking || permission === null || permission === 'unsupported'} className="text-primary underline disabled:cursor-not-allowed disabled:text-gray-500">{checking ? 'Waiting for browser…' : permission === 'default' ? 'Request browser permission' : 'Check browser permission'}</button>
        <Link to="/client/support" className="text-primary underline">View support replies</Link>
      </div>
    </section>
  );
}
