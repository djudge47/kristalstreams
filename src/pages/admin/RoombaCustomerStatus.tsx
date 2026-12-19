import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { checkCrmStatus } from '../../../_shared/ks-crm-status-retry.js';

interface LineStatus {
  customerId: string; lineId: string; username: string; checkedAt: string; expiresAt: string;
  connectionsAllowed: number; trial: boolean; enabled: boolean; adminEnabled: boolean;
  access: 'expired' | 'disabled' | 'within_service_period';
  identityCheck?: 'paid-line-binding'; savedUsername?: string; credentialsOutOfSync?: boolean;
}
interface Props { customerId: string; panelId: number; username: string; savedExpiresAt?: string | null }
const expirationDate = (value?: string | null) => {
  if (!value) return null;
  // Accept timestamp values with an explicit offset only. A panel's wall-clock
  // text is not enough evidence to correct a stored provider expiration.
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};
const easternExpiration = (date: Date) => date.toLocaleString('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
});

const matchesSavedIdentity=(line:LineStatus,username:string)=>line.username===username ||
  (line.identityCheck==='paid-line-binding'&&line.savedUsername===username&&line.credentialsOutOfSync===true&&/^[A-Za-z0-9_.-]{3,64}$/.test(line.username));

const RoombaCustomerStatus: React.FC<Props> = ({ customerId, panelId, username, savedExpiresAt }) => {
  const [storedLine, setLine] = useState<LineStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const line = storedLine?.customerId === customerId && storedLine.lineId === String(panelId)
    && matchesSavedIdentity(storedLine,username) ? storedLine : null;
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    setLine(null); setError(null); setBusy(false); setWaitUntil(null); setWaitSeconds(0);
    return () => { const request = controller.current; controller.current = null; request?.abort(); };
  }, [customerId, panelId, username]);
  useEffect(() => {
    if (waitUntil === null) return;
    const tick = () => setWaitSeconds(Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [waitUntil]);
  const cancel = () => {
    const request = controller.current;
    if (!request) return;
    controller.current = null;
    request.abort();
    setBusy(false); setWaitUntil(null); setWaitSeconds(0);
    setError('Status check cancelled. No saved records changed.');
  };
  const check = async () => {
    if (controller.current) return;
    const request = new AbortController(); controller.current = request;
    setBusy(true); setError(null); setLine(null); setWaitUntil(null); setWaitSeconds(0);
    try {
      const { response, payload } = await checkCrmStatus({ customerId, signal: request.signal,
        getToken: async () => {
          const { data, error: authError } = await supabase.auth.getSession();
          return authError ? null : data.session?.access_token;
        },
        onWait: seconds => {
          if (controller.current !== request || request.signal.aborted) return;
          setWaitUntil(seconds === null ? null : Date.now() + seconds * 1000);
          setWaitSeconds(seconds ?? 0);
        },
      });
      if (controller.current !== request || request.signal.aborted) return;
      if (!response.ok) throw new Error(payload?.error || 'XUI status could not be checked.');
      const result = payload?.line;
      if (payload?.mode !== 'read-only' || payload.databaseWrites !== false || result?.customerId !== customerId
        || result.lineId !== String(panelId) || !matchesSavedIdentity(result,username) || !Number.isFinite(Date.parse(result.checkedAt))
        || !Number.isFinite(Date.parse(result.expiresAt)) || !Number.isInteger(result.connectionsAllowed)
        || ![result.trial, result.enabled, result.adminEnabled].every(value => typeof value === 'boolean')
        || !['expired', 'disabled', 'within_service_period'].includes(result.access)) throw new Error('The matching XUI status could not be verified.');
      setLine(result);
    } catch (failure) {
      if (controller.current === request) setError(request.signal.aborted ? 'The status check timed out. Try again shortly.'
        : failure instanceof Error ? failure.message : 'XUI status could not be checked.');
    } finally {
      if (controller.current === request) { controller.current = null; setBusy(false); setWaitUntil(null); setWaitSeconds(0); }
    }
  };
  const expired = line && Date.parse(line.expiresAt) <= Date.now();
  const providerExpiration = line ? expirationDate(line.expiresAt) : null;
  const savedExpiration = expirationDate(savedExpiresAt);
  const expirationsMatch = providerExpiration && savedExpiration
    ? providerExpiration.getTime() === savedExpiration.getTime() : null;
  return <div className="border-t border-gray-800 px-4 py-3">
    <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void check()}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-cyan-500/30 px-3 py-2 text-xs font-semibold text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
      {busy ? (waitUntil !== null ? 'Waiting for XUI…' : 'Checking XUI…') : 'Check XUI status'}
    </button>{busy && <button type="button" onClick={cancel} className="min-h-11 rounded-lg border border-gray-700 px-3 py-2 text-xs font-semibold text-gray-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">Cancel</button>}</div>
    {busy && waitUntil !== null && <p className="mt-3 text-xs leading-5 text-cyan-200">XUI safety cooldown. Retrying automatically in {waitSeconds} seconds.</p>}
    {busy && waitUntil !== null && <span role="status" className="sr-only">XUI is busy. This check will retry automatically.</span>}
    <div aria-live="polite" role="status">{line && <div className="mt-3 space-y-1 text-xs leading-5 text-gray-300">
      <p className="font-semibold text-cyan-300">{expired ? 'Expired' : line.access === 'disabled' ? 'Disabled' : 'Enabled · within service period'}{line.trial ? ' · Trial' : ''}</p>
      {line.credentialsOutOfSync&&line.identityCheck==='paid-line-binding'&&<div role="alert" className="my-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-amber-200"><p className="font-semibold">XUI username changed</p><p>Current XUI username: <strong className="break-all">{line.username}</strong></p><p>Saved CRM username: <span className="break-all">{username}</span></p><p>The permanent paid line ID and reseller match. The login has not been synchronized; do not renew or purchase a replacement. No CRM or provider records were changed.</p></div>}
      <p>Provider expires: {providerExpiration ? easternExpiration(providerExpiration) : 'Unverified'} (America/New_York)</p>
      <p>Connections allowed: {line.connectionsAllowed} · Line {line.enabled ? 'enabled' : 'disabled'} · Provider {line.adminEnabled ? 'enabled' : 'disabled'}</p>
      {providerExpiration && <details className="rounded-lg border border-gray-700 p-3">
        <summary className="cursor-pointer text-cyan-200">Compare expiration timestamps</summary>
        <dl className="mt-2 space-y-2">
          <div><dt className="text-gray-400">XUI expiration · America/New_York</dt><dd>{easternExpiration(providerExpiration)}</dd>
            <dd className="break-all"><code>{providerExpiration.toISOString()}</code> (UTC)</dd></div>
          <div><dt className="text-gray-400">Saved CRM expiration · America/New_York</dt><dd>{savedExpiration ? easternExpiration(savedExpiration) : 'Unverified'}</dd>
            {savedExpiration && <dd className="break-all"><code>{savedExpiration.toISOString()}</code> (UTC)</dd>}</div>
        </dl>
        <p className={`mt-2 ${expirationsMatch === false ? 'text-amber-200' : 'text-gray-300'}`}>
          {expirationsMatch === true ? 'The exact expiration timestamps match.'
            : expirationsMatch === false ? 'The exact expiration timestamps differ. Review the difference before updating CRM.'
              : 'The saved CRM expiration could not be compared.'}
        </p>
        <p className="mt-1 text-gray-400">These times are shown in America/New_York regardless of your device timezone. This comparison changes no records.</p>
      </details>}
      <p className="text-gray-400">Checked {new Date(line.checkedAt).toLocaleString()}. This does not confirm playback or whether the customer is online.</p>
    </div>}</div>
    {error && <p role="alert" className="mt-3 text-xs leading-5 text-amber-200">{error}</p>}
  </div>;
};

export default RoombaCustomerStatus;

