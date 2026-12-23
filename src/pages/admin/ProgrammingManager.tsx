import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Plus, RotateCcw, Save, ShieldCheck, Tv } from 'lucide-react';
import {
  APPROVED_BOUQUETS, approvedProgrammingDraft, exportProgrammingDraft,
  loadProgrammingDraft, validateProgrammingDraft,
  type ProgrammingDraft,
} from '../../../_shared/ks-programming-draft.js';

import { PROGRAMMING_CATALOG, VERIFIED_DEFAULT_IDS, selectCatalogBouquet } from '../../../_shared/ks-programming-catalog.js';
import { loadCrmProgramming, saveCrmProgramming } from '../../lib/crm-programming';
import type { ProgrammingConfig } from '../../../_shared/ks-programming-config.js';

const initialDraft = () => {
  try { return loadProgrammingDraft(window.localStorage); }
  catch { return { draft: approvedProgrammingDraft(), saved: false, error: 'Local storage is unavailable.' }; }
};

export default function ProgrammingManager() {
  const [previousLocal] = useState(initialDraft);
  const [draft, setDraft] = useState<ProgrammingDraft>(approvedProgrammingDraft);
  const [central, setCentral] = useState<ProgrammingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const requestRef = useRef<AbortController | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(true);
  const catalog = [...new Set([...APPROVED_BOUQUETS, ...PROGRAMMING_CATALOG.map(item => item.name), ...draft.additional])];
  const visible = catalog.filter(label => label.toLowerCase().includes(search.trim().toLowerCase()) && (!selectedOnly || draft.selected.includes(label)));
  const saved = central !== null && JSON.stringify(draft) === JSON.stringify(central.draft);
  const readOnly = loading || saving || central === null || reloadRequired;
  const hasLocalDraft = previousLocal.saved && central !== null &&
    previousLocal.draft.selected.length > 0 && JSON.stringify(previousLocal.draft) !== JSON.stringify(central.draft);

  useEffect(() => {
    const controller = new AbortController();
    requestRef.current = controller;
    let active = true;
    setLoading(true);
    setError('');
    setMessage('');
    void loadCrmProgramming(controller.signal).then(config => {
      if (!active) return;
      setCentral(config);
      setDraft(config.draft);
      setReloadRequired(false);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof Error ? reason.message : 'The CRM configuration could not be loaded.');
      setReloadRequired(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
      requestRef.current?.abort();
    };
  }, [reloadKey]);

  function reload() {
    if (!saved && central && !window.confirm('Reload saved CRM programming and discard unsaved edits?')) return;
    setReloadKey(value => value + 1);
  }

  function change(next: ProgrammingDraft) {
    if (readOnly) return;
    try {
      setDraft(validateProgrammingDraft(next));
      setMessage('');
      setError('');
    } catch {
      setError('Use a unique bouquet name, 1–100 characters, without control characters (maximum 200 bouquets).');
    }
  }

  function addBouquet() {
    if (readOnly) return;
    const label = name.trim();
    if (!label || catalog.some(value => value.toLowerCase() === label.toLowerCase())) {
      setError('Enter a new, unique provider bouquet name.');
      return;
    }
    try {
      const next = validateProgrammingDraft({ ...draft, additional: [...draft.additional, label], selected: [...draft.selected, label] });
      setDraft(next);
      setName('');
      setError('');
      setMessage('');
    } catch {
      setError('Use a unique bouquet name, 1–100 characters, without control characters (maximum 200 bouquets).');
    }
  }

  async function saveDraft() {
    if (readOnly || !central || !draft.selected.length) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const config = await saveCrmProgramming(draft, central.revision, controller.signal);
      if (controller.signal.aborted) return;
      setCentral(config);
      setDraft(config.draft);
      setMessage('Programming configuration saved centrally in the CRM. No customer or XUI changes were made.');
    } catch (reason: unknown) {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : 'Save could not be confirmed. Reload the CRM configuration.');
      setReloadRequired(true);
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  function downloadDraft() {
    let url: string | undefined;
    try {
      const review = exportProgrammingDraft(draft);
      url = URL.createObjectURL(new Blob([JSON.stringify(review, null, 2) + '\n'], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'kristal-streams-programming-review.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setError('');
      setMessage('Review exported. This file cannot activate provider programming.');
    } catch {
      setMessage('');
      setError('Unable to export the programming review.');
    } finally {
      if (url) {
        const downloadUrl = url;
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 text-gray-200">
      <header className="space-y-3">
        <Link to="/admin/crm" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-gray-300 hover:text-white">
          <ArrowLeft size={18} aria-hidden="true" /> Back to Customer Workspace
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Tv className="h-7 w-7 text-red-400" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-white sm:text-3xl">Programming Manager</h1>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-yellow-500/10 px-3 py-1 text-sm font-semibold text-amber-200">{loading ? 'Loading configuration…' : reloadRequired || !central ? 'Configuration unavailable · Reload required' : saving ? 'Saving configuration…' : saved ? 'Configuration saved' : 'Unsaved changes'}</span>
        </div>
        <p className="max-w-3xl text-sm leading-6 text-gray-400">Choose groups for future subscriptions. The saved provider list is from December 22, 2026. All 110 directory IDs are matched to the provider panel; only approved defaults are authorized for paid provisioning. Saving updates the central CRM configuration. Live XUI assignment is locked.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="bouquet-heading" className="rounded-2xl border border-gray-700 bg-gray-800/90 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="bouquet-heading" className="text-lg font-semibold text-white">Default bouquets</h2>
            <span className="text-sm text-gray-400">{draft.selected.length} selected</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <input type="search" aria-label="Search programming groups" placeholder="Search country or programming" value={search} onChange={event => { setSearch(event.target.value); if (event.target.value) setSelectedOnly(false); }} className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-600 bg-gray-900 px-3 text-sm text-white" />
            <button type="button" aria-pressed={selectedOnly} onClick={() => setSelectedOnly(value => !value)} className="min-h-11 rounded-lg border border-gray-600 px-4 text-sm text-white">{selectedOnly ? 'Show all groups' : 'Show selected'}</button>
          </div>
          <p className="mt-2 text-xs text-gray-400">{visible.length} of {catalog.length} groups · Counts from saved provider list, not live.</p>
          <div className="mt-4 space-y-2">
            {visible.map(bouquet => (
              <div key={bouquet} className="flex items-center gap-2 rounded-xl border border-gray-700 bg-gray-900/70 p-3">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input type="checkbox" disabled={readOnly} checked={draft.selected.includes(bouquet)} onChange={event => { try { change(selectCatalogBouquet(draft,bouquet,event.target.checked)); } catch { setError('Selection could not be added. Check the saved catalog and try again.'); } }} className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 break-words">
                    <span className="block font-semibold text-white">{bouquet}</span>
                    <span className="block text-xs text-gray-400">{Object.prototype.hasOwnProperty.call(VERIFIED_DEFAULT_IDS,bouquet) ? 'Verified default ID ' + VERIFIED_DEFAULT_IDS[bouquet] : (PROGRAMMING_CATALOG.find(item=>item.name===bouquet) ? 'Directory ID '+PROGRAMMING_CATALOG.find(item=>item.name===bouquet)?.providerId+' · Not authorized for automatic assignment' : 'Provider ID not verified')}</span>
                  </span>
                </label>
                {PROGRAMMING_CATALOG.some(item => item.name===bouquet) && <span className="text-xs text-gray-400">{PROGRAMMING_CATALOG.filter(item=>item.name===bouquet).map(item => [item.streams===null?'Streams unknown':item.streams>0?item.streams.toLocaleString()+' streams':'',item.movies===null?'Movies unknown':item.movies>0?item.movies.toLocaleString()+' movies':'',item.series===null?'Series unknown':item.series>0?item.series.toLocaleString()+' series':'',item.stations===null?'Stations unknown':item.stations>0?item.stations.toLocaleString()+' stations':''].filter(Boolean).join(' · '))}</span>}
                {draft.additional.includes(bouquet) && !PROGRAMMING_CATALOG.some(item => item.name===bouquet) && <button type="button" disabled={readOnly} onClick={() => change({
                  ...draft, additional: draft.additional.filter(value => value !== bouquet),
                  selected: draft.selected.filter(value => value !== bouquet),
                })} className="min-h-11 shrink-0 rounded-lg px-2 text-xs font-semibold text-gray-300 hover:bg-gray-700" aria-label={'Remove draft category ' + bouquet}>Remove</button>}
              </div>
            ))}
          </div>
          <div className="mt-5 border-t border-gray-700 pt-4">
            <label htmlFor="programming-bouquet-name" className="block text-sm font-semibold text-white">Add another bouquet for review</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input id="programming-bouquet-name" disabled={readOnly} value={name} maxLength={100} onChange={event => setName(event.target.value)} placeholder="Exact provider bouquet name" className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-600 bg-gray-900 px-3 text-sm text-white" />
              <button type="button" disabled={readOnly} onClick={addBouquet} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold hover:bg-gray-700"><Plus size={16} aria-hidden="true" /> Add</button>
            </div>
            <p className="mt-2 text-xs text-gray-400">Additional names remain unverified until matched to the provider.</p>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-gray-700 bg-gray-800/90 p-4 sm:p-5">
            <div className="flex items-center gap-2"><ShieldCheck className="text-green-400" size={22} aria-hidden="true" /><h2 className="font-semibold text-white">Customer safeguards</h2></div>
            <dl className="mt-4 space-y-3 text-sm">
              {[
                ['Existing customers', 'Unchanged'],
                ['Renewals', 'Preserve current programming'],
                ['Automatic assignment', 'Locked · Not active'],
                ['Provider writes', 'Unavailable'],
                ['Customer overrides', 'Not enabled'],
              ].map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2 border-b border-gray-700 py-2"><dt className="text-gray-400">{label}</dt><dd className="font-medium text-white">{value}</dd></div>)}
            </dl>
          </section>
          <section className="space-y-3 rounded-2xl border border-gray-700 bg-gray-800/90 p-4 sm:p-5">
            <h2 className="font-semibold text-white">Programming configuration</h2>
            <p className="text-sm text-gray-400" aria-live="polite">{loading ? 'Loading saved CRM configuration…' : central ? (saved && !reloadRequired ? 'Saved centrally in the CRM · Revision ' + central.revision : 'Unsaved changes or reload required.') : 'Central configuration unavailable.'} XUI assignment remains disabled.</p>
            {hasLocalDraft && <button type="button" disabled={readOnly} onClick={() => change(previousLocal.draft)} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-gray-600 px-4 font-semibold disabled:opacity-50">Use previous browser draft</button>}
            <button type="button" disabled={loading || saving} onClick={reload} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-gray-600 px-4 font-semibold disabled:opacity-50">Reload saved CRM configuration</button>
            <button type="button" disabled={readOnly || saved || !draft.selected.length} onClick={() => void saveDraft()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Save size={18} aria-hidden="true" /> {saving ? 'Saving…' : 'Save programming configuration'}</button>
            <button type="button" disabled={!draft.selected.length} onClick={downloadDraft} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50"><Download size={18} aria-hidden="true" /> Export for verification</button>
            <button type="button" disabled={readOnly} onClick={() => change(approvedProgrammingDraft())} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-gray-300 hover:bg-gray-700"><RotateCcw size={16} aria-hidden="true" /> Restore approved defaults</button>
          </section>
        </aside>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-200">{message}</p>}
    </div>
  );
}

