import { validateProgrammingDraft } from './ks-programming-draft.js';

export const PROGRAMMING_CONFIG_TABLE = 'ks_crm_programming_config';
export const PROGRAMMING_CONFIG_COLUMNS = 'id,revision,selected,additional,updated_at';
const validRevision = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;

export function parseProgrammingConfig(row) {
  if (!row || row.id !== 1 || !validRevision(row.revision) ||
    typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at))) throw new Error('Invalid configuration response.');
  const draft = validateProgrammingDraft({ version: 1, selected: row.selected, additional: row.additional });
  if (!draft.selected.length) throw new Error('Invalid empty saved selection.');
  return { revision: row.revision, updatedAt: row.updated_at, draft };
}
export function programmingUpdateBody(value) {
  const draft = validateProgrammingDraft(value);
  if (!draft.selected.length) throw new Error('Select at least one bouquet.');
  return { selected: draft.selected, additional: draft.additional };
}
export async function isRecoveryProgrammingPatch(request, url) {
  if (request.method !== 'PATCH' || url.pathname !== '/rest/v1/' + PROGRAMMING_CONFIG_TABLE ||
    [...url.searchParams.keys()].sort().join(',') !== 'id,revision,select' ||
    url.searchParams.get('id') !== 'eq.1' ||
    url.searchParams.get('select') !== PROGRAMMING_CONFIG_COLUMNS) return false;
  const rev = url.searchParams.get('revision') || '';
  if (!/^eq\.[1-9][0-9]{0,9}$/.test(rev) || !validRevision(Number(rev.slice(3)))) return false;
  try {
    const body = await request.clone().json();
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).sort().join(',') !== 'additional,selected') return false;
    programmingUpdateBody({ version: 1, selected: body.selected, additional: body.additional });
    return true;
  } catch { return false; }
}

