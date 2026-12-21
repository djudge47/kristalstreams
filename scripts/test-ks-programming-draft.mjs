import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  APPROVED_BOUQUETS, PROGRAMMING_DRAFT_KEY, approvedProgrammingDraft, validateProgrammingDraft,
  loadProgrammingDraft, saveProgrammingDraft, exportProgrammingDraft,
} from '../_shared/ks-programming-draft.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
test('exact approved defaults and no provider IDs', () => {
  assert.deepEqual(APPROVED_BOUQUETS, ['USA Channels', 'Movies English', 'Series English']);
  assert.deepEqual(approvedProgrammingDraft().selected, APPROVED_BOUQUETS);
  const exported = exportProgrammingDraft(approvedProgrammingDraft());
  assert.deepEqual(exported.bouquets, APPROVED_BOUQUETS.map(name => ({name, providerId: null, verification: 'pending'})));
  assert.equal(exported.providerWritesEnabled, false);
  assert.equal(exported.automaticAssignmentEnabled, false);
  assert.equal(exported.scope, 'future_new_subscriptions_only');
  assert.equal(exported.existingCustomers, 'preserve');
  assert.equal(exported.renewals, 'preserve');
});
test('draft edits and persistence are isolated', () => {
  const storage = memoryStorage();
  const initial = loadProgrammingDraft(storage);
  assert.equal(initial.saved, false);
  const draft = { version: 1, additional: ['Test Sports'], selected: ['USA Channels', 'Test Sports'] };
  assert.deepEqual(saveProgrammingDraft(storage, draft), draft);
  assert.deepEqual(loadProgrammingDraft(storage), { draft, saved: true, error: null });
  assert.deepEqual(approvedProgrammingDraft().selected, APPROVED_BOUQUETS);
  assert.equal(exportProgrammingDraft(draft).bouquets.length, 2);
});
test('unknown, duplicate, invalid or tampered names fail closed', () => {
  const base = approvedProgrammingDraft();
  const invalid = [
    { ...base, selected: ['Unknown'] },
    { ...base, additional: ['usa channels'] },
    { ...base, selected: ['USA Channels', 'USA Channels'] },
    { ...base, additional: [' Bad name'] },
    { ...base, additional: ['Bad\nname'] },
    { ...base, providerId: 1 },
    { ...base, automaticAssignmentEnabled: true },
    { ...base, version: 2 },
  ];
  for (const value of invalid) assert.throws(() => validateProgrammingDraft(value));
  assert.throws(() => saveProgrammingDraft(memoryStorage(), {...base, selected: []}));
  assert.throws(() => exportProgrammingDraft({...base, selected: []}));
});
test('invalid or inaccessible storage restores approved defaults without a write', () => {
  const storage = memoryStorage();
  storage.setItem(PROGRAMMING_DRAFT_KEY, '{broken');
  const result = loadProgrammingDraft(storage);
  assert.deepEqual(result.draft, approvedProgrammingDraft());
  assert.equal(result.saved, false);
  assert.ok(result.error);
  assert.equal(storage.getItem(PROGRAMMING_DRAFT_KEY), '{broken');
  assert.ok(loadProgrammingDraft({getItem(){throw Error('denied')}}).error);
  assert.throws(() => saveProgrammingDraft({setItem(){throw Error('denied')}}, approvedProgrammingDraft()));
});
test('route is nested under admin, linked in CRM, and page has no direct network/provider calls', async () => {
  const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
  const [app, layout, crm, page, config] = await Promise.all([
    read('src/App.tsx'), read('src/pages/admin/AdminLayout.tsx'), read('src/pages/admin/CRMOperationsCenter.tsx'),
    read('src/pages/admin/ProgrammingManager.tsx'), read('vercel.json'),
  ]);
  const adminSection = app.slice(app.indexOf('<Route path="admin" element={<A.Layout />}'));
  assert.ok(adminSection.includes('<Route path="crm/programming" element={<A.ProgrammingManager />} />'));
  assert.ok(layout.includes("path: '/admin/crm/programming'"));
  assert.ok(crm.includes('to="/admin/crm/programming"'));
  assert.doesNotMatch(page, /\b(?:fetch|supabase|XMLHttpRequest)\b|\/api\/|iptv_customers/);
  assert.equal(JSON.parse(config).git.deploymentEnabled, false);
});

