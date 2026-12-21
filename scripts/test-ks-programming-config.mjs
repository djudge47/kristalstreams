import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { approvedProgrammingDraft } from '../_shared/ks-programming-draft.js';
import { isRecoveryProgrammingPatch, parseProgrammingConfig, programmingUpdateBody, PROGRAMMING_CONFIG_COLUMNS, PROGRAMMING_CONFIG_TABLE } from '../_shared/ks-programming-config.js';

const selection = approvedProgrammingDraft();
const body = programmingUpdateBody(selection);
const base = 'https://example.invalid/rest/v1/' + PROGRAMMING_CONFIG_TABLE;
const url = base + '?id=eq.1&revision=eq.1&select=' + encodeURIComponent(PROGRAMMING_CONFIG_COLUMNS);
function check(address, data = body, method = 'PATCH') {
  const req = new Request(address, { method, ...(method === 'GET' ? {} : { body: JSON.stringify(data) }) });
  return isRecoveryProgrammingPatch(req, new URL(address));
}
test('exact singleton revision-specific draft patch is allowed', async () => {
  assert.equal(await check(url), true);
  assert.equal(await check(url, { selected: ['Movies English'], additional: [] }), true);
});
test('guard rejects unscoped updates, all activation fields and unsafe values', async () => {
  for (const address of [base, url.replace('eq.1&revision','eq.2&revision'), url.replace('revision=eq.1','revision=gt.0'), url+'&id=eq.1', url.replace(PROGRAMMING_CONFIG_TABLE,'iptv_customers')]) assert.equal(await check(address), false);
  for (const payload of [{...body,revision:2},{...body,automaticAssignmentEnabled:true},{...body,providerId:1},{...body,selected:[]},{...body,selected:['Unknown']},{...body,additional:['usa channels']},{...body,selected:['USA Channels','USA Channels']}]) assert.equal(await check(url,payload),false);
  assert.equal(await check(url,body,'POST'),false);
});
test('verified response requires the singleton revision and valid draft', () => {
  const row = {id:1,revision:1,updated_at:'2026-12-18T00:00:00Z',...body};
  assert.deepEqual(parseProgrammingConfig(row), {revision:1,updatedAt:row.updated_at,draft:selection});
  for (const bad of [{...row,id:2},{...row,revision:0},{...row,selected:[]},{...row,updated_at:'bad'}]) assert.throws(()=>parseProgrammingConfig(bad));
});
test('CRM adapter is isolated and uses optimistic concurrency', async () => {
  const read = path => readFile(new URL('../'+path,import.meta.url),'utf8');
  const [adapter,page,guard,sql] = await Promise.all(['src/lib/crm-programming.ts','src/pages/admin/ProgrammingManager.tsx','src/lib/supabase.ts','payment-release/sql/ks-crm-programming-config.sql'].map(read));
  assert.match(adapter,/\.update\(body\)\.eq\('id', 1\)\.eq\('revision', revision\)/);
  assert.match(adapter,/from\(PROGRAMMING_CONFIG_TABLE\)/);
  assert.doesNotMatch(adapter,/iptv_customers|profiles|\/api\/|providerId|\.insert\(|\.delete\(|\.rpc\(/);
  assert.match(page,/saveCrmProgramming\(draft, central.revision/);
  assert.match(guard,/await isRecoveryProgrammingPatch\(request,url\)/);
  assert.match(sql,/enable row level security/);
  assert.match(sql,/grant update\(selected, additional\)/);
  assert.match(sql,/ks_private\.is_crm_admin\(\)/);
  assert.doesNotMatch(sql,/iptv_customers|profiles|ks_payment_receipts/);
});

