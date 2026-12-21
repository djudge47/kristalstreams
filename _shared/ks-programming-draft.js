// CRM review state only. Never use this module as a provisioning payload.
// The provider has not supplied an authoritative bouquet name/ID mapping.
export const APPROVED_BOUQUETS = Object.freeze(['USA Channels', 'Movies English', 'Series English']);
export const PROGRAMMING_DRAFT_KEY = 'ks.crm.programming-draft.v1';
const maxBouquets = 200;
const validName = name => typeof name === 'string' && name === name.trim() &&
  name.length > 0 && name.length <= 100 && !/[\u0000-\u001f\u007f]/u.test(name);
const normalize = names => {
  if (!Array.isArray(names) || names.length > maxBouquets || !names.every(validName)) throw new Error('Invalid bouquet names.');
  const seen = new Set();
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error('Duplicate bouquet name.');
    seen.add(key);
  }
  return [...names];
};
export function approvedProgrammingDraft() {
  return { version: 1, selected: [...APPROVED_BOUQUETS], additional: [] };
}
export function validateProgrammingDraft(value) {
  if (!value || typeof value !== 'object' || value.version !== 1 ||
    Object.keys(value).sort().join(',') !== 'additional,selected,version') throw new Error('Invalid programming draft.');
  const additional = normalize(value.additional);
  const catalog = normalize([...APPROVED_BOUQUETS, ...additional]);
  const selected = normalize(value.selected);
  if (!selected.every(name => catalog.includes(name))) throw new Error('Selection is outside the draft catalog.');
  return { version: 1, selected: catalog.filter(name => selected.includes(name)), additional };
}
export function loadProgrammingDraft(storage) {
  try {
    const raw = storage.getItem(PROGRAMMING_DRAFT_KEY);
    if (raw === null) return { draft: approvedProgrammingDraft(), saved: false, error: null };
    return { draft: validateProgrammingDraft(JSON.parse(raw)), saved: true, error: null };
  } catch {
    return { draft: approvedProgrammingDraft(), saved: false, error: 'Saved draft could not be read. Approved defaults restored; save explicitly to replace the local draft.' };
  }
}
export function saveProgrammingDraft(storage, value) {
  const draft = validateProgrammingDraft(value);
  if (!draft.selected.length) throw new Error('Select at least one bouquet before saving.');
  storage.setItem(PROGRAMMING_DRAFT_KEY, JSON.stringify(draft));
  return draft;
}
export function exportProgrammingDraft(value) {
  const draft = validateProgrammingDraft(value);
  if (!draft.selected.length) throw new Error('Select at least one bouquet before exporting.');
  return {
    schemaVersion: 1,
    status: 'review_draft',
    scope: 'future_new_subscriptions_only',
    automaticAssignmentEnabled: false,
    providerWritesEnabled: false,
    existingCustomers: 'preserve',
    renewals: 'preserve',
    bouquets: draft.selected.map(name => ({ name, providerId: null, verification: 'pending' })),
  };
}

