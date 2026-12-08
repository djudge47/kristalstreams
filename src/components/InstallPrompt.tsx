import React, { useEffect, useRef, useState } from 'react';
import { X, Smartphone } from 'lucide-react';
import { Link } from 'react-router-dom';


const DISMISS_KEY = 'installPromptDismissed9506';
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const SHOW_DELAY_MS = 3000;
const EXPANDED_FOR_MS = 5000;
type PromptState = 'hidden' | 'expanded' | 'minimized';

const InstallPrompt: React.FC = () => {
  const [prompt, setPrompt] = useState<PromptState>('hidden');
  const collapseTimer = useRef<number>();
  const panel = useRef<HTMLDivElement>(null);
  const collapsePending = useRef(false);

  useEffect(() => {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
    let dismissedAt = 0;
    try { dismissedAt = Number(localStorage.getItem(DISMISS_KEY)); } catch { /* Setup help stays usable when storage is blocked. */ }
    const recentlyDismissed = Number.isFinite(dismissedAt) && dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_FOR_MS;
    if (isStandalone || recentlyDismissed) return;
    const timer = window.setTimeout(() => {
      setPrompt('expanded');
      collapseTimer.current = window.setTimeout(() => {
        if (panel.current?.contains(document.activeElement)) {
          collapsePending.current = true;
          return;
        }
        setPrompt('minimized');
      }, EXPANDED_FOR_MS);
    }, SHOW_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(collapseTimer.current);
    };
  }, []);

  const handleDismiss = () => {
    window.clearTimeout(collapseTimer.current);
    collapsePending.current = false;
    setPrompt('hidden');
    try { localStorage.setItem(DISMISS_KEY, Date.now().toString()); } catch { /* Dismissing must still work. */ }
  };

  if (prompt === 'hidden') return null;

  if (prompt === 'minimized') return (
    <Link
      to="/download-app"
      onClick={handleDismiss}
      aria-label="App and device setup"
      className="fixed bottom-24 right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-600 bg-dark-100 px-3 text-sm font-semibold text-white shadow-lg transition-colors hover:border-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <Smartphone size={16} className="text-red-300" aria-hidden="true" />
      App
    </Link>
  );

  return (
    <div
      ref={panel}
      onBlur={event => {
        if (collapsePending.current && !event.currentTarget.contains(event.relatedTarget)) {
          collapsePending.current = false;
          setPrompt('minimized');
        }
      }}
      className="fixed bottom-24 right-4 z-40 w-[calc(100%-2rem)] max-w-sm motion-safe:animate-slide-up"
    >
      <div className="rounded-xl border border-gray-800 bg-dark-100 p-5 shadow-2xl">
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white"
          aria-label="Dismiss"
        >
          <X size={20} />
        </button>

        <div className="mb-4 flex items-start gap-4">
          <div className="rounded-lg bg-primary/20 p-3">
            <Smartphone className="text-primary" size={24} />
          </div>
          <div className="flex-1 pr-5">
            <h3 className="mb-1 text-lg font-semibold text-white">Apps &amp; Device Setup</h3>
            <p className="text-sm text-gray-400">Keep your existing streaming app. Find device setup help or add a website shortcut.</p>
          </div>
        </div>

        <p className="mb-4 text-sm text-gray-300">Already installed? Keep your current app and saved users.</p>
        <div className="flex gap-2">
          <button type="button" onClick={handleDismiss} className="flex-1 rounded-lg bg-dark-200 px-4 py-2.5 font-medium text-white transition-colors hover:bg-dark-300">Not Now</button>
          <Link to="/download-app" onClick={handleDismiss} className="flex flex-1 items-center justify-center rounded-lg bg-primary px-4 py-2.5 font-medium text-white transition-colors hover:bg-red-700">Setup Help</Link>
        </div>
      </div>
    </div>
  );
};

export default InstallPrompt;
