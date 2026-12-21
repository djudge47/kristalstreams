import assert from 'node:assert/strict';
import { buildRenewalReview, compareChannelGroups } from '../_server/ks-roomba-renewal-review.js';
import { buildPreservationReview } from '../_server/ks-crm-renewal-preservation-review.js';
import { createRoombaCrmRoute } from '../_server/ks-roomba-crm-route.js';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { build } from 'esbuild';
import { renderToStaticMarkup } from 'react-dom/server';

const now = Date.parse('2026-10-21T16:30:00Z');
const checkedAt = new Date(now).toISOString();
const customerId = '11111111-1111-4111-8111-111111111111';
const line = { id: '123', username: 'fictional-customer', resellerId: '12', packageId: '9', expiresAt: '2027-08-04T21:46:37Z',
  connections: 1, trial: false, enabled: true, adminEnabled: true, bouquetIds: [10, 11] };
const pkg = { id: '9', name: '12 Months + 1 Connection', maxConnections: 1, bouquets: [10, 11],
  trial: null, paid: { count: 12, unit: 'months', credits: 2.75 }, issues: [] };
const base = { line, account: { credits: '68' }, packages: [pkg], checkedAt };
let count = 0;
async function test(name, run) { await run(); console.log(`PASS: ${name}`); count++; }
const review = patch => buildRenewalReview({ ...base, ...patch }, now);
await test('same active paid package uses provider calendar months and exact credits, without execution capability', () => {
  const r = review();
  assert.equal(r.status, 'review_ready'); assert.equal(r.durationMonths, 12); assert.equal(r.estimatedCredits, 2.75);
  assert.equal(r.creditsAvailable, 68); assert.equal(r.executionEnabled, false); assert.equal(r.sent, false);
  assert.ok(!Object.hasOwn(r, 'expiresAt')); assert.ok(!Object.hasOwn(r, 'fields')); assert.ok(!Object.hasOwn(r, 'approvalToken'));
});
await test('trial conversion, expired lines, boundary expiry and disabled flags require manual review', () => {
  for (const patch of [{ trial: true }, { expiresAt: checkedAt }, { expiresAt: '2026-01-01Z' }, { enabled: false }, { adminEnabled: false }]) {
    const r = review({ line: { ...line, ...patch } }); assert.equal(r.status, 'manual_review'); assert.ok(r.blockers.length); assert.equal(r.executionEnabled, false);
  }
});
await test('unreadable and insufficient credit balances never become a ready review', () => {
  for (const credits of [null, '', '-1', 'not-a-number', Infinity, 1000001, {}, '2.74']) {
    const r = review({ account: { credits } }); assert.equal(r.status, 'manual_review');
  }
  assert.equal(review({ account: { credits: '2.75' } }).status, 'review_ready');
});
await test('missing current package cannot fall back to an alternative or cheaper plan', () => {
  const alternative = { ...pkg, id: '88', name: '1 Month + 1 Connection', paid: { count: 1, unit: 'months', credits: 1 } };
  const r = review({ packages: [alternative] }); assert.equal(r.status, 'manual_review'); assert.equal(r.estimatedCredits, null);
  const same = review({ packages: [alternative, pkg] }); assert.equal(same.durationMonths, 12); assert.equal(same.estimatedCredits, 2.75);
});
await test('same-package group and allowance changes block readiness, while group order is harmless', () => {
  for (const patch of [{ bouquetIds: [10, 12] }, { bouquetIds: [] }, { bouquetIds: [10, 10, 11] }, { connections: 2 }]) {
    assert.equal(review({ line: { ...line, ...patch } }).status, 'manual_review');
  }
  assert.equal(review({ line: { ...line, bouquetIds: [11, 10] } }).status, 'review_ready');
});
await test('comparison identifies exact sorted differences without changing either selection', () => {
  const actual = [30, 10, 20]; const expected = [40, 10, 50];
  assert.deepEqual(compareChannelGroups(actual, expected), { status: 'different', lineCount: 3, packageCount: 3, lineOnly: [20, 30], packageOnly: [40, 50] });
  assert.deepEqual(actual, [30, 10, 20]); assert.deepEqual(expected, [40, 10, 50]);
  assert.deepEqual(compareChannelGroups([10, 20], [20, 10]), { status: 'match', lineCount: 2, packageCount: 2, lineOnly: [], packageOnly: [] });
});
await test('unverified or duplicate selections never appear as an empty successful match', () => {
  for (const invalid of [null, [], ['10'], [0], [-1], [10, 10], [2147483648], ['sensitive-text']]) {
    const result = compareChannelGroups(invalid, [10]); assert.equal(result.status, 'unverified'); assert.equal(result.lineCount, null);
    assert.deepEqual(result.lineOnly, []); assert.deepEqual(result.packageOnly, []); assert.ok(!JSON.stringify(result).includes('sensitive-text'));
  }
});
await test('comparison includes every differing group at the supported limit without truncation', () => {
  const actual = Array.from({ length: 2000 }, (_, i) => i + 1);
  const expected = Array.from({ length: 2000 }, (_, i) => i + 2001);
  const r = compareChannelGroups(actual, expected); assert.equal(r.lineOnly.length, 2000); assert.equal(r.packageOnly.length, 2000);
  assert.deepEqual(r.lineOnly, actual); assert.deepEqual(r.packageOnly, expected);
  assert.equal(compareChannelGroups([...actual, 4001], expected).status, 'unverified');
});
await test('incomplete, alternative, inconsistent and trial packages cannot become ready', () => {
  for (const patch of [{ name: 'VIP package' }, { name: `${pkg.name} (Without Adults)` }, { issues: ['Incomplete'] },
    { maxConnections: 2 }, { trial: { count: 36, unit: 'hours', credits: 0 } }, { bouquets: null },
    { paid: { count: 365, unit: 'days', credits: 2.75 } }, { paid: { ...pkg.paid, credits: 0 } }, { paid: { ...pkg.paid, count: 1 } }]) {
    const r = review({ packages: [{ ...pkg, ...patch }] }); assert.equal(r.status, 'manual_review');
  }
});
await test('malformed or ambiguous catalogs fail verification without rendering provider text', () => {
  for (const packages of [[], [pkg, pkg], [{ ...pkg, paid: { ...pkg.paid, credits: -1 } }]]) assert.throws(() => review({ packages }));
  const r = review({ packages: [{ ...pkg, name: '<script>sensitive-text</script>' }] });
  assert.ok(!JSON.stringify(r).includes('sensitive-text')); assert.equal(r.packageName, null);
});
await test('one-minute freshness and expiry are recalculated for cached reviews', () => {
  assert.equal(buildRenewalReview(base, now + 60001).status, 'manual_review');
  assert.throws(() => review({ checkedAt: new Date(now + 2000).toISOString() }));
  assert.throws(() => review({ checkedAt: 'invalid' }));
  const nearExpiry = { ...base, line: { ...line, expiresAt: new Date(now + 1000).toISOString() } };
  assert.equal(buildRenewalReview(nearExpiry, now).status, 'review_ready');
  assert.equal(buildRenewalReview(nearExpiry, now + 1000).status, 'manual_review');
});
await test('review construction does not mutate inputs or make any network request', () => {
  const before = JSON.stringify(base); const original = globalThis.fetch;
  globalThis.fetch = () => { throw Error('Network forbidden'); };
  try { review(); assert.equal(JSON.stringify(base), before); } finally { globalThis.fetch = original; }
});
await test('preservation preview accepts a verified subset and exposes exact groups without an approval capability', () => {
  const context = { ...base, account: { id: '12', credits: '68' }, packages: [{ ...pkg, bouquets: [10,11,12,13] }] };
  const customer = { id: customerId, external_id: 123, username: line.username };
  const r = buildPreservationReview(context, customer, now);
  assert.equal(r.status,'review_ready');assert.deepEqual(r.currentGroupIds,[10,11]);assert.equal(r.packageGroupCount,4);
  assert.equal(r.executionEnabled,false);assert.equal(r.sent,false);assert.equal(r.mode,'review-only');
  assert.equal(Date.parse(r.validUntil),now+30000);
  for(const field of ['fingerprint','approvalToken','form','resellerId','bouquetIds'])assert.ok(!Object.hasOwn(r,field));
});
await test('preservation preview rejects expired evidence, changed identities, out-of-package groups and unreadable cost', () => {
  const context = { ...base, account: { id: '12', credits: '68' } }, customer = { id: customerId, external_id: 123, username: line.username };
  for(const patch of [{checkedAt:new Date(now-30001).toISOString()},{line:{...line,bouquetIds:[99]}},
    {line:{...line,username:'different'}},{account:{id:'12',credits:'not-a-number'}},
    {packages:[{...pkg,paid:{...pkg.paid,credits:0.0000001}}]}]){
    const r=buildPreservationReview({...context,...patch},customer,now);assert.equal(r.status,'manual_review');assert.equal(r.preservesCurrentSelection,false);assert.ok(r.blockers.length);
  }
});

function fixture(settings = {}) {
  const state = { now, user: { id: customerId, email: 'djudge47@gmail.com', email_confirmed_at: checkedAt }, ...settings };
  const calls = { auth: 0, crm: 0, actions: [] };
  const env = { VERCEL_ENV: 'preview', VITE_SUPABASE_URL: 'https://wftfxerblhlsxiijtfbo.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'fictional-anon', SUPABASE_SERVICE_ROLE_KEY: 'fictional-service', ROOMBA_PREVIEW_SECRET: 'fictional-preview', ...settings.env };
  const createClient = (_url, key) => key === 'fictional-anon' ? { auth: { async getUser() { calls.auth++; return { data: { user: state.user } }; } } }
    : { from(table) { assert.equal(table, 'iptv_customers'); return {
      select(columns) { assert.equal(columns, settings.statusOnly ? 'id,external_id,username' : 'id,external_id,username,expiration_at'); calls.crm++; return this; },
      eq(field, id) { assert.equal(field, 'id'); assert.equal(id, customerId); return this; },
      async maybeSingle() { return { data: { id: customerId, external_id: 123, username: line.username } }; },
    }; } };
  const readFactory = settings => async (req, res) => {
    assert.equal(req.method, 'GET'); calls.actions.push(settings.readAction);
    if (state.wait) await state.wait;
    const common = { mode: 'read-only', databaseWrites: false, transport: 'fixie' };
    if (state.readFailure?.action === settings.readAction) return res.status(state.readFailure.code || 502)
      .json({ ...common, status: 'connection_failed', ...state.readFailure.body });
    if (settings.readAction === 'user_info') return res.status(200).json({ ...common, status: 'connected', account: { id: '12', credits: 68 } });
    if (settings.readAction === 'get_line') {
      assert.equal(settings.lineId, '123'); return res.status(200).json({ ...common, status: 'line_ready', line: { ...line, ...state.line, password: 'sensitive-password' } });
    }
    assert.equal(settings.readAction, 'packages');
    if (state.packageFails) throw Error('sensitive-provider-error');
    state.now += state.packageDelay || 0;
    return res.status(200).json({ ...common, status: 'packages_ready', packages: state.packages || [pkg] });
  };
  const handler = createRoombaCrmRoute({ env, createClient, readFactory, now: () => state.now });
  return { state, calls, async request({ method = 'GET', query = {}, token = 'fictional-token' } = {}) {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ method, headers: { authorization: token ? `Bearer ${token}` : '' }, query: { view: 'customer-renewal', customerId,
      packageId: '88', action: 'edit_line', confirmed: 'true', ...query } }, res);
    const output = JSON.stringify(res.body);
    for (const secret of ['sensitive-', 'fictional-token', 'fictional-service', 'fictional-preview', 'renewalContext', 'bouquetIds', 'resellerId']) assert.ok(!output.includes(secret));
    return res;
  } };
}
await test('shared route verifies current line and catalog with documented GETs, ignores mutation overrides', async () => {
  const f = fixture(); const r = await f.request(); assert.equal(r.code, 200); assert.equal(r.body.renewal.status, 'review_ready');
  assert.deepEqual(f.calls.actions, ['user_info', 'get_line', 'packages']); assert.equal(r.body.databaseWrites, false);
  assert.equal(r.body.renewal.durationMonths, 12); assert.equal(r.body.line.lineId, '123'); assert.equal(f.calls.crm, 1);
});
await test('write methods, Production, missing login and ordinary users never contact CRM/provider', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) { const f = fixture(); assert.equal((await f.request({ method })).code, 405); assert.equal(f.calls.crm, 0); }
  const prod = fixture({ env: { VERCEL_ENV: 'production' } }); assert.equal((await prod.request()).code, 404); assert.equal(prod.calls.auth, 0);
  const missing = fixture(); assert.equal((await missing.request({ token: '' })).code, 401); assert.equal(missing.calls.crm, 0);
  const ordinary = fixture({ user: { id: customerId, email: 'customer@example.invalid', email_confirmed_at: checkedAt } });
  assert.equal((await ordinary.request()).code, 403); assert.equal(ordinary.calls.crm, 0); assert.equal(ordinary.calls.actions.length, 0);
});
await test('identity mismatch stops before reading packages; package failures do not return partial success', async () => {
  const wrong = fixture({ line: { resellerId: '99' } }); assert.equal((await wrong.request()).code, 502); assert.equal(wrong.calls.actions.length, 2);
  const failure = fixture({ packageFails: true }); const r = await failure.request(); assert.equal(r.code, 502); assert.equal(r.body.renewal, undefined);
  assert.equal((await failure.request()).code, 429);
});
await test('cache revalidates identity and auth and reloads evidence after the preservation window', async () => {
  const f = fixture({ packageDelay: 45000 }); const first = await f.request(); assert.equal(first.body.renewal.status, 'review_ready');
  assert.equal(first.body.preservation.status,'manual_review');
  f.state.now += 16000; f.state.packageDelay=0;
  const second = await f.request(); assert.equal(second.body.cached, false); assert.equal(second.body.preservation.status,'review_ready');
  f.state.now += 1;assert.equal((await f.request()).body.cached,true);
  assert.equal(f.calls.auth, 3); assert.equal(f.calls.crm, 3); assert.equal(f.calls.actions.length, 6);
  f.state.user = null; assert.equal((await f.request()).code, 401);
});
await test('simultaneous renewal reviews coalesce without creating execution capability', async () => {
  let release; const wait = new Promise(resolve => { release = resolve; }); const f = fixture({ wait });
  const a = f.request(); const b = f.request(); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.calls.actions.length, 1);
  release(); const results = await Promise.all([a, b]); assert.ok(results.every(r => r.body.renewal.executionEnabled === false));
  assert.deepEqual(f.calls.actions, ['user_info', 'get_line', 'packages']);
});
await test('each failed read reports only its fixed stage and sanitized reason, with no customer override', async () => {
  for (const [action, body, step, reason] of [
    ['user_info', { reason: 'PROXY_HTTP_429' }, 'account', 'rate_limited'],
    ['get_line', { upstreamStatus: 403 }, 'line', 'provider_refused'],
    ['packages', { reason: 'KS_INVALID_JSON' }, 'packages', 'invalid_response'],
    ['packages', { reason: 'sensitive-custom-error', error: 'sensitive-provider-error' }, 'packages', 'connection_failed'],
  ]) {
    const f = fixture({ readFailure: { action, body } }); const r = await f.request();
    assert.equal(r.code, 502); assert.deepEqual(r.body.diagnostic, { step, reason });
    assert.equal(r.body.line, undefined); assert.ok(r.body.error.includes('Saved CRM records have not changed'));
    assert.ok(!JSON.stringify(r.body).includes('sensitive-'));
  }
});
// The legacy renewal approval controls are not mounted in the current status card.
// Backend approval, replay and refreshed-evidence tests remain in
// test-ks-crm-renewal-test-approval.mjs and the requested-order component has
// its own UI tests. Here exercise the actual read-only customer status card.
const require = createRequire(import.meta.url);
const reactPath = require.resolve('react');
const directory = await mkdtemp(join(process.cwd(), 'node_modules', '.ks-renewal-view-'));
const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
const originalDateNow = Date.now;
try {
  const built = await build({ entryPoints: ['src/pages/admin/RoombaCustomerStatus.tsx'], bundle: true, write: false,
    platform: 'node', format: 'esm', jsx: 'automatic', external: ['react/jsx-runtime', 'react-dom', 'lucide-react'],
    plugins: [{ name: 'renewal-fixture', setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: 'hooks', namespace: 'fixture' }));
      builder.onResolve({ filter: /\/lib\/supabase$/ }, () => ({ path: 'auth', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js', contents: args.path === 'hooks'
        ? `import React from ${JSON.stringify(reactPath)}; export default React;
           export const useState=initial=>{const s=globalThis.__ksRenewalHooks;const i=s.cursor++;if(!(i in s.values))s.values[i]=initial;return[s.values[i],v=>{s.values[i]=typeof v==='function'?v(s.values[i]):v;}];};
           export const useRef=initial=>{const s=globalThis.__ksRenewalHooks;const i=s.cursor++;if(!(i in s.values))s.values[i]={current:initial};return s.values[i];};
           export const useEffect=()=>{};`
        : 'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"fictional-token"}}})}};' }));
      builder.onResolve({ filter: new RegExp('^' + reactPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }, () => ({ path: reactPath, external: true }));
    } }] });
  const path = join(directory, 'component.mjs'); await writeFile(path, built.outputFiles[0].text);
  const { default: Component } = await import(pathToFileURL(path).href);
  globalThis.window = { setTimeout, clearTimeout };
  const render = (props = {}) => { globalThis.__ksRenewalHooks.cursor = 0; return Component({ customerId, panelId: 123, username: line.username, ...props }); };
  const findButton = (node, label) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) return node.map(child => findButton(child, label)).find(Boolean);
    if (node.type === 'button' && JSON.stringify(node.props.children).includes(label)) return node;
    return findButton(node.props?.children, label);
  };
  const connect = f => {
    Date.now = () => f.state.now;
    globalThis.__ksRenewalHooks = { cursor: 0, values: [] };
    globalThis.fetch = async (url, options) => {
      const parsed = new URL(url, 'https://fictional.example.invalid');
      assert.equal(parsed.pathname, '/api/ks-roomba-crm');
      assert.equal(options.method, 'GET');
      assert.equal(parsed.searchParams.get('view'), 'customer-status');
      assert.equal(parsed.searchParams.get('customerId'), customerId);
      assert.equal([...parsed.searchParams.keys()].length,2);
      assert.equal(options.headers.Authorization, 'Bearer fictional-token');
      const r=await f.request({method:options.method,query:Object.fromEntries(parsed.searchParams)});
      return new Response(JSON.stringify(r.body),{status:r.code,headers:{'content-type':'application/json'}});
    };
  };
  const statusFixture = (settings={}) => fixture({statusOnly:true,...settings});
  const click = async () => { const button=findButton(render(),'Check XUI status');assert.ok(button);button.props.onClick();await new Promise(resolve=>setImmediate(resolve)); };
  await test('actual customer status card has no automatic read or approval/submit controls', () => {
    const f=statusFixture();connect(f);const tree=render(),markup=renderToStaticMarkup(tree);
    assert.ok(markup.includes('Check XUI status'));
    for(const forbidden of ['Review renewal','Approve renewal','Save test approval','type="submit"'])assert.ok(!markup.includes(forbidden));
    assert.equal(f.calls.auth,0);
  });
  await test('actual status click crosses client, authorized route and provider reads without mutation',async()=>{
    const f=statusFixture();connect(f);await click();const markup=renderToStaticMarkup(render());
    assert.ok(markup.includes('Enabled · within service period'));
    assert.ok(markup.includes('Connections allowed: 1'));
    assert.ok(markup.includes('This does not confirm playback or whether the customer is online.'));
    assert.ok(!markup.includes('sensitive-'));
    assert.deepEqual(f.calls.actions,['user_info','get_line']);
  });
  await test('expiration comparison shows exact UTC seconds and fixed New York times across device timezones',async()=>{
    const previousZone=process.env.TZ;
    try{
      for(const zone of ['UTC','America/New_York','Asia/Tokyo']){
        process.env.TZ=zone;const f=statusFixture();connect(f);await click();
        const markup=renderToStaticMarkup(render({savedExpiresAt:'2027-08-04T17:46:37.000Z'}));
        for(const value of ['Compare expiration timestamps','5:46:37 PM EDT','1:46:37 PM EDT','2027-08-04T21:46:37.000Z','2027-08-04T17:46:37.000Z','The exact expiration timestamps differ.'])assert.ok(markup.includes(value),value);
        assert.deepEqual(f.calls.actions,['user_info','get_line']);
      }
    }finally{if(previousZone===undefined)delete process.env.TZ;else process.env.TZ=previousZone;}
  });
  await test('comparison matches instants across offsets and never guesses a timezone for invalid saved dates',async()=>{
    const f=statusFixture();connect(f);await click();
    assert.ok(renderToStaticMarkup(render({savedExpiresAt:'2027-08-04T17:46:37-04:00'})).includes('The exact expiration timestamps match.'));
    for(const savedExpiresAt of [undefined,null,'','invalid','2027-08-04T21:46:37']){
      const markup=renderToStaticMarkup(render({savedExpiresAt}));assert.ok(markup.includes('The saved CRM expiration could not be compared.'));assert.ok(!markup.includes('The exact expiration timestamps match.'));
    }
    assert.ok(renderToStaticMarkup(render({savedExpiresAt:'2027-08-04T21:46:36Z'})).includes('The exact expiration timestamps differ.'));
  });
  await test('expired trial and disabled line states are shown without changing the record',async()=>{
    for(const [patch,label] of [[{expiresAt:checkedAt,trial:true},'Expired · Trial'],[{enabled:false},'Disabled']]){
      const f=statusFixture({line:patch});connect(f);await click();
      assert.ok(renderToStaticMarkup(render()).includes(label));assert.deepEqual(f.calls.actions,['user_info','get_line']);
    }
  });
  await test('switching customer identity immediately hides old provider details',async()=>{
    const f=statusFixture();connect(f);await click();
    const markup=renderToStaticMarkup(render({customerId:'22222222-2222-4222-8222-222222222222',panelId:999,username:'other-customer'}));
    assert.ok(!markup.includes('Compare expiration timestamps'));assert.ok(!markup.includes('Provider expires:'));
  });
  await test('malformed status or changed identity cannot appear verified',async()=>{
    for(const patch of [{customerId:'wrong-customer'},{lineId:'999'},{username:'wrong-username'},{expiresAt:'invalid'},{access:'unknown'}]){
      const f=statusFixture();connect(f);const fetch=globalThis.fetch;
      globalThis.fetch=async(...args)=>{const response=await fetch(...args),body=await response.json();Object.assign(body.line,patch);return new Response(JSON.stringify(body),{status:200});};
      await click();const markup=renderToStaticMarkup(render());
      assert.ok(markup.includes('The matching XUI status could not be verified.'));
      assert.ok(!markup.includes('Provider expires:'));
    }
  });
  await test('failed refresh removes previous ready result and shows safe diagnostic',async()=>{
    const f=statusFixture();connect(f);await click();assert.ok(renderToStaticMarkup(render()).includes('Provider expires:'));
    f.state.now+=61000;f.state.readFailure={action:'get_line',body:{reason:'TIMEOUT',error:'sensitive-provider-error'}};
    await click();let markup=renderToStaticMarkup(render());assert.ok(markup.includes('role="alert"'));assert.ok(!markup.includes('Provider expires:'));assert.ok(!markup.includes('sensitive-'));
  });
  await test('double click coalesces and cancellation ignores late provider response',async()=>{
    let release;const wait=new Promise(resolve=>release=resolve);const f=statusFixture({wait});connect(f);
    const button=findButton(render(),'Check XUI status');button.props.onClick();button.props.onClick();
    await new Promise(resolve=>setImmediate(resolve));assert.equal(f.calls.auth,1);
    const cancel=findButton(render(),'Cancel');assert.ok(cancel);cancel.props.onClick();
    release();await new Promise(resolve=>setImmediate(resolve));
    const markup=renderToStaticMarkup(render());assert.ok(markup.includes('Status check cancelled. No saved records changed.'));assert.ok(!markup.includes('Provider expires:'));
  });
} finally {
  globalThis.fetch = originalFetch;
  Date.now = originalDateNow;
  if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
  delete globalThis.__ksRenewalHooks;
  await rm(directory, { recursive: true, force: true });
}
console.log(`${count} renewal review checks passed. Synthetic data only; no provider writes, credits or customer changes.`);
