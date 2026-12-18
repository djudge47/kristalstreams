import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Plus, RotateCcw, Save, ShieldCheck, Tv } from 'lucide-react';
import {
  APPROVED_BOUQUETS, approvedProgrammingDraft, exportProgrammingDraft,
  loadProgrammingDraft, saveProgrammingDraft, validateProgrammingDraft,
  type ProgrammingDraft,
} from '../../../_shared/ks-programming-draft.js';

const initialDraft = () => {
  try { return loadProgrammingDraft(window.localStorage); }
  catch { return { draft: approvedProgrammingDraft(), saved: false, error: 'Local storage is unavailable.' }; }
};

export default function ProgrammingManager() {
  const [initial] = useState(initialDraft);
  const [draft, setDraft] = useState<ProgrammingDraft>(initial.draft);
  const [savedDraft, setSavedDraft] = useState<ProgrammingDraft | null>(initial.saved ? initial.draft : null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(initial.error || '');
  const catalog = [...APPROVED_BOUQUETS, ...draft.additional];
  const saved = savedDraft !== null && JSON.stringify(draft) === JSON.stringify(savedDraft);

  function change(next: ProgrammingDraft) {
    try {
      setDraft(validateProgrammingDraft(next));
      setMessage('');
      setError('');
    } catch {
      setError('Use a unique bouquet name, 1–100 characters, without control characters (maximum 200 bouquets).');
    }
  }

  function addBouquet() {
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

  function saveDraft() {
    try {
      const value = saveProgrammingDraft(window.localStorage, draft);
      setDraft(value);
      setSavedDraft(value);
      setError('');
      setMessage('Draft saved in this browser. No customer or XUI changes were made.');
    } catch {
      setError('Draft could not be saved. Check that a bouquet is selected and browser storage is available.');
      setMessage('');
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
          <span className="rounded-full border border-yellow-500/30 bg-yellow-500/10 px-3 py-1 text-sm font-semibold text-yellow-200">Draft only · Assignment disabled</span>
        </div>
        <p className="max-w-3xl text-sm leading-6 text-gray-400">Choose the programming you want for future new subscriptions. Your approved defaults are included; provider bouquet IDs must be verified before any automatic assignment can be enabled.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <section aria-labelledby="bouquet-heading" className="rounded-2xl border border-gray-700 bg-gray-800/90 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="bouquet-heading" className="text-lg font-semibold text-white">Default bouquets</h2>
            <span className="text-sm text-gray-400">{draft.selected.length} selected</span>
          </div>
          <div className="mt-4 space-y-2">
            {catalog.map(bouquet => (
              <div key={bouquet} className="flex items-center gap-2 rounded-xl border border-gray-700 bg-gray-900/70 p-3">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input type="checkbox" checked={draft.selected.includes(bouquet)} onChange={event => change({
                    ...draft,
                    selected: event.target.checked ? [...draft.selected, bouquet] : draft.selected.filter(value => value !== bouquet),
                  })} className="h-5 w-5 shrink-0 accent-red-500" />
                  <span className="min-w-0 break-words">
                    <span className="block font-semibold text-white">{bouquet}</span>
                    <span className="block text-xs text-gray-400">{APPROVED_BOUQUETS.includes(bouquet) ? 'Approved baseline' : 'Additional draft category'} · Provider ID unverified</span>
                  </span>
                </label>
                {!APPROVED_BOUQUETS.includes(bouquet) && <button type="button" onClick={() => change({
                  ...draft, additional: draft.additional.filter(value => value !== bouquet),
                  selected: draft.selected.filter(value => value !== bouquet),
                })} className="min-h-11 shrink-0 rounded-lg px-2 text-xs font-semibold text-gray-300 hover:bg-gray-700" aria-label={'Remove draft category ' + bouquet}>Remove</button>}
              </div>
            ))}
          </div>
          <div className="mt-5 border-t border-gray-700 pt-4">
            <label htmlFor="programming-bouquet-name" className="block text-sm font-semibold text-white">Add another bouquet for review</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input id="programming-bouquet-name" value={name} maxLength={100} onChange={event => setName(event.target.value)} placeholder="Exact provider bouquet name" className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-600 bg-gray-900 px-3 text-sm text-white" />
              <button type="button" onClick={addBouquet} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold hover:bg-gray-700"><Plus size={16} aria-hidden="true" /> Add</button>
            </div>
            <p className="mt-2 text-xs text-gray-400">The full provider catalog is not connected. An added name remains unverified.</p>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-gray-700 bg-gray-800/90 p-4 sm:p-5">
            <div className="flex items-center gap-2"><ShieldCheck className="text-green-400" size={22} aria-hidden="true" /><h2 className="font-semibold text-white">Customer safeguards</h2></div>
            <dl className="mt-4 space-y-3 text-sm">
              {[
                ['Existing customers', 'Unchanged'],
                ['Renewals', 'Preserve current programming'],
                ['Automatic assignment', 'Disabled'],
                ['Provider writes', 'Unavailable'],
                ['Customer overrides', 'Not enabled'],
              ].map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-1 border-b border-gray-700 pb-2 last:border-b-0"><dt className="text-gray-400">{label}</dt><dd className="font-medium text-white">{value}</dd></div>)}
            </dl>
          </section>
          <section className="space-y-3 rounded-2xl border border-gray-700 bg-gray-800/90 p-4 sm:p-5">
            <h2 className="font-semibold text-white">Review configuration</h2>
            <p className="text-sm text-gray-400">{saved ? 'Saved locally in this browser.' : 'Draft not yet saved.'} Nothing is synchronized to XUI or the CRM database.</p>
            <button type="button" disabled={!draft.selected.length} onClick={saveDraft} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Save size={18} aria-hidden="true" /> Save local draft</button>
            <button type="button" disabled={!draft.selected.length} onClick={downloadDraft} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50"><Download size={18} aria-hidden="true" /> Export for verification</button>
            <button type="button" onClick={() => change(approvedProgrammingDraft())} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-gray-300 hover:bg-gray-700"><RotateCcw size={16} aria-hidden="true" /> Restore approved defaults</button>
          </section>
        </aside>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-green-500/30 bg-green-950/30 p-3 text-sm text-green-200">{message}</p>}
    </div>
  );
}
