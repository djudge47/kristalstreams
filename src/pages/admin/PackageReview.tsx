import { useEffect, useRef, useState } from 'react';
import { buildPackageSummary } from '../../../_shared/ks-roomba-package-summary.js';
import type { RoombaPackage } from '../../../_shared/ks-roomba-setup.js';
import { supabase } from '../../lib/supabase';

export default function PackageReview() {
  const [packages, setPackages] = useState<RoombaPackage[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [summaryMessage, setSummaryMessage] = useState('');
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);

  useEffect(() => () => {
    const request = controller.current;
    controller.current = null;
    request?.abort();
  }, []);
  useEffect(() => {
    if (!cooldown) return;
    const timeout = window.setTimeout(() => setCooldown(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timeout);
  }, [cooldown]);

  const loadPackages = async () => {
    if (busy.current || cooldown) return;
    busy.current = true;
    const request = new AbortController();
    controller.current = request;
    const timeout = window.setTimeout(() => request.abort(), 25000);
    setLoading(true);
    setSummaryMessage('');
    setError(null);
    setPackages(null);
    setCheckedAt(null);
    try {
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError || !data.session?.access_token) throw new Error('Please sign in again to your admin account.');
      const response = await fetch('/api/ks-roomba-crm?view=package-review', {
        method: 'GET', cache: 'no-store', signal: request.signal,
        headers: { Accept: 'application/json', Authorization: `Bearer ${data.session.access_token}` },
      });
      const payload = await response.json().catch(() => null);
      if (request.signal.aborted || controller.current !== request) return;
      if (!response.ok) {
        setCooldown(Math.min(60, Math.max(0, Number(payload?.retryAfterSeconds) || 0)));
        throw new Error(payload?.error || 'Packages could not be loaded. Please try again.');
      }
      if (payload?.status !== 'packages_ready' || !Array.isArray(payload.packages) || !Number.isFinite(Date.parse(payload.checkedAt))) {
        throw new Error('The package list could not be verified.');
      }
      setPackages(payload.packages as RoombaPackage[]);
      setCheckedAt(payload.checkedAt);
      setCooldown(Math.max(1, Math.ceil((60000 - Math.max(0, Date.now() - Date.parse(payload.checkedAt))) / 1000)));
    } catch (failure) {
      if (controller.current === request) setError(request.signal.aborted ? 'The package check took too long. Please try again.' : failure instanceof Error ? failure.message : 'Packages could not be loaded.');
    } finally {
      window.clearTimeout(timeout);
      busy.current = false;
      if (controller.current === request) { controller.current = null; setLoading(false); }
    }
  };

  const downloadPackageSummary = () => {
    setSummaryMessage('');
    try {
      const summary = buildPackageSummary(packages || [], checkedAt || '');
      const blob = new Blob([JSON.stringify(summary, null, 2) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = `KristalStreams-Roomba-Packages-${new Date(summary.checkedAt).toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        setSummaryMessage('Package summary downloaded. You can attach this JSON file for plan matching.');
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setSummaryMessage('The summary could not be downloaded. Reload packages and try again.');
    }
  };

  return (
    <section className="mx-auto max-w-3xl p-6 text-white">
      <h1 className="text-2xl font-bold">XUI Package Review</h1>
      <p className="mt-2 text-gray-300">Load the reseller catalog and download a summary for package verification.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" onClick={loadPackages} disabled={loading || cooldown > 0}
          className="rounded-lg bg-red-700 px-4 py-3 font-semibold hover:bg-red-600 disabled:opacity-60">
          {loading ? 'Loading packages…' : cooldown ? `Refresh in ${cooldown}s` : 'Load packages'}
        </button>
        {packages && (
          <button type="button" onClick={downloadPackageSummary}
            className="rounded-lg border border-gray-600 px-4 py-3 font-semibold hover:bg-gray-800">
            Download package summary
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-4 text-red-300">{error}</p>}
      {packages && <p role="status" className="mt-4 text-gray-300">{summaryMessage || `${packages.length} packages loaded.`}</p>}
    </section>
  );
}
