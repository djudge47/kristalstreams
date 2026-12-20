import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ESLint } from 'eslint';
import React from 'react';

// All data, timers and browser services below are fictional and local.
const directory = await mkdtemp(join(process.cwd(), 'node_modules', '.ks-quality-'));
const originals = new Map();
function replaceGlobal(name, value) {
  if (!originals.has(name)) originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
let hooks;
replaceGlobal('__ksQualityHooks', {
  useState(initial) {
    const i = hooks.index++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? initial() : initial;
    return [hooks.slots[i], v => { hooks.slots[i] = typeof v === 'function' ? v(hooks.slots[i]) : v; }];
  },
  useRef(initial) {
    const i = hooks.index++;
    return hooks.slots[i] ??= {current:initial};
  },
  useCallback(fn, deps) {
    const i = hooks.index++;
    if (!sameDeps(hooks.slots[i]?.deps, deps)) hooks.slots[i] = { fn, deps };
    return hooks.slots[i].fn;
  },
  useEffect(fn, deps) {
    const i = hooks.index++;
    if (!sameDeps(hooks.slots[i]?.deps, deps)) {
      const previous = hooks.slots[i];
      hooks.slots[i] = { deps };
      hooks.pending.push(() => { previous?.cleanup?.(); hooks.slots[i].cleanup = fn(); });
    }
  },
});
function resetHooks() { hooks = { slots: [], pending: [], index: 0 }; }
function render(fn, attach = () => {}) {
  hooks.index = 0;
  const value = fn();
  attach(value);
  for (const effect of hooks.pending.splice(0)) effect();
  return value;
}
function unmount() { for (const slot of hooks.slots) slot?.cleanup?.(); }
const nodes = e => !React.isValidElement(e) ? [] : [e, ...React.Children.toArray(e.props.children).flatMap(nodes)];
const hookSource = `import React from ${JSON.stringify(import.meta.resolve('react'))};
export default React;
export const {useState,useCallback,useEffect,useRef}=globalThis.__ksQualityHooks;`;
let fileNumber = 0;
async function compile(entry, fixtures = {}) {
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
    external: ['react/jsx-runtime', 'lucide-react', 'zustand'],
    define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_SUPABASE_URL: 'https://fixture.invalid' }) },
    plugins: [{ name: 'offline-fixtures', setup(b) {
      b.onResolve({ filter: /^file:/ }, a => ({ path: a.path, external: true }));
      b.onResolve({ filter: /.*/ }, a => Object.hasOwn(fixtures, a.path) ? { path: a.path, namespace: 'fixture' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ loader: 'js', contents: fixtures[a.path] }));
    } }],
  });
  const file = join(directory, `${++fileNumber}.mjs`);
  await writeFile(file, result.outputFiles[0].text);
  return import(pathToFileURL(file));
}

try {
  const [lint] = await new ESLint().lintText('const value: any = 1; value;', { filePath: 'src/quality-fixture.ts' });
  assert.ok(lint.messages.some(m => m.ruleId === '@typescript-eslint/no-explicit-any'));
  assert.ok(lint.messages.some(m => m.ruleId === '@typescript-eslint/no-unused-expressions'));
  console.log('PASS: the real lint configuration rejects loose types and unused expressions without crashing');

  let execute;
  const queries = [];
  replaceGlobal('__ksQualityDB', {
    from(table) {
      const q = { table, filters: [] };
      for (const name of ['select', 'order', 'returns', 'single', 'limit']) q[name] = () => q;
      q.eq = (...args) => { q.filters.push(args); return q; };
      // Deliberately PromiseLike, without Promise.catch or Promise.finally.
      q.then = (resolve, reject) => { queries.push(q); return Promise.resolve().then(() => execute(q)).then(resolve, reject); };
      return q;
    },
    rpc(name) { return { then: (resolve, reject) => Promise.resolve().then(() => execute({ rpc: name })).then(resolve, reject) }; },
  });
  const api = await compile('src/lib/api.ts', { './supabase': 'export const supabase=globalThis.__ksQualityDB;' });
  const links = [{ id: 'fixture-link', title: 'Support', url: '/support', order: 1 }];
  execute = q => { assert.equal(q.table, 'footer_links'); return { data: links, error: null }; };
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  try {
    assert.deepEqual(await api.getFooterLinks(), links);
    assert.deepEqual(await api.getFooterLinks(), links);
    assert.equal(queries.length, 1, 'A matching cached response should not issue a second request');
    now += 5 * 60 * 1000 + 1;
    await api.getFooterLinks();
    assert.equal(queries.length, 2, 'Expired cache must refresh through the thenable');
  } finally { Date.now = originalNow; }
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    const problem = new Error('Fictional database failure');
    execute = () => ({ data: null, error: problem });
    await assert.rejects(api.getDashboardData('fictional-owner'), error => error === problem);
    execute = () => { throw new TypeError('Failed to fetch'); };
    assert.deepEqual(await api.getDashboardData('fictional-owner'), { profile: null, tickets: null });
    execute = q => ({ data: q.table === 'profiles' ? { id: 'fictional-owner' } : [], error: null });
    assert.deepEqual(await api.getDashboardData('fictional-owner'), { profile: { id: 'fictional-owner' }, tickets: [] });
  } finally { console.error = originalError; console.warn = originalWarn; }
  console.log('PASS: real query helpers accept thenables, refresh expired cache and preserve database/network failure outcomes');

  for (const [entry, heading] of [
    ['src/pages/support/Article.tsx', 'Article not found'],
    ['src/pages/support/Guide.tsx', 'Guide not found'],
  ]) {
    const Component = (await compile(entry, {
      react: hookSource,
      'react-router-dom': 'export const useParams=()=>({slug:"fictional-unknown"}); export const Link=()=>null; export const Navigate=()=>null;',
      '../../lib/supabase': 'throw Error("Public help must not read connected data");',
    })).default;
    resetHooks();
    const tree = render(Component);
    assert.ok(nodes(tree).some(e => e.type === 'h1' && e.props.children === heading));
    unmount();
  }
  console.log('PASS: actual article and guide screens provide safe not-found navigation without querying missing sources or counters');

  // The old confirm-checkout serverless function was retired. Exercise its
  // replacement: the live payment status handler's actual input and authorization gates.
  const {createLivePaymentStatus} = await compile('payment-release/_server/ks-live-payment-status.js', {
    './ks-preview-payment-adapter.js': 'export const createLiveBindingReader=()=>{throw Error("Unexpected default binding read");};',
    '../../_server/ks-checkout-intent.js': 'export const verifiedCheckoutIntent=()=>{throw Error("Unexpected intent access");};',
    './ks-payment-validation.js': 'export const validatePaidSession=()=>{throw Error("Unexpected payment validation");};',
    './ks-paid-settlement.js': 'export const verifySettledPaidIntent=()=>{throw Error("Unexpected payment settlement");};',
  });
  let access = 0;
  const forbidden = () => {access++; throw Error('Unexpected auth, binding or payment access');};
  const enabledEnv = {VERCEL_ENV:'production',KS_LIVE_PAYMENT_STATUS_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false'};
  const dependencies = {auth:{auth:{getUser:forbidden}},admin:{rpc:forbidden},stripe:{checkout:{sessions:{retrieve:forbidden}}},loadBinding:forbidden};
  const status = createLivePaymentStatus({env:enabledEnv,...dependencies});
  const response = () => ({
    code: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  });
  const headers = {origin:'https://kristalstream.com','content-type':'application/json',authorization:'Bearer fictional-token'};
  let res = response();
  await createLivePaymentStatus({env:{},...dependencies})({method:'POST',headers,body:{sessionId:'cs_live_Fictional'}},res);
  assert.equal(res.code,503);
  res=response(); await status({method:'GET',headers},res); assert.equal(res.code,405);
  res=response(); await status({method:'POST',headers:{...headers,origin:'https://other.invalid'}},res); assert.equal(res.code,403);
  res=response(); await status({method:'POST',headers:{...headers,authorization:''}},res); assert.equal(res.code,401);
  for (const sessionId of [null, {}, 'not-a-session', 'cs_test_bad;input', 'cs_live_bad;input']) {
    res = response();
    await status({ method:'POST',headers, body:{sessionId} }, res);
    assert.equal(res.code,400);
    assert.equal(res.headers['Cache-Control'],'private, no-store, max-age=0');
  }
  assert.equal(access,0);
  console.log('PASS: the actual replacement payment-status handler rejects disabled runtime, invalid methods, origins, missing token and invalid references before authentication or payment access');

  let handler, signatureCalls = 0, failure = new Error('Fictional invalid signature');
  replaceGlobal('Deno', { env: { get: () => 'fictional-fixture' }, serve: fn => { handler = fn; } });
  replaceGlobal('EdgeRuntime', { waitUntil() { throw Error('Unsigned event must not start fulfillment'); } });
  replaceGlobal('__ksQualityStripe', {
    webhooks: { async constructEventAsync(body, signature) {
      signatureCalls++;
      assert.equal(body, '{ "fictional": true }\n');
      assert.equal(signature, 'fictional-signature');
      throw failure;
    } },
  });
  const edgeFixtures = {
    'jsr:@supabase/functions-js/edge-runtime.d.ts': '',
    'npm:stripe@17.7.0': 'export default function Stripe(){return globalThis.__ksQualityStripe;}',
    'npm:@supabase/supabase-js@2.49.1': 'export const createClient=()=>({from(){throw Error("Unexpected database access");},auth:{getUser(){throw Error("Unexpected Auth access");}}});',
  };
  await compile('supabase/functions/stripe-checkout/index.ts', edgeFixtures);
  assert.equal((await handler(new Request('https://fixture.invalid', { method: 'GET' }))).status, 405);
  for (const mode of [null, 1, {}, 'not-a-mode']) {
    const result = await handler(new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify({ price_id: 'fixture', success_url: 'https://fixture.invalid/success', cancel_url: 'https://fixture.invalid/cancel', mode }) }));
    assert.equal(result.status, 400);
  }
  assert.equal((await handler(new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify({ price_id: 'fixture', success_url: 'https://fixture.invalid/success', cancel_url: 'https://fixture.invalid/cancel', mode: 'payment' }) }))).status, 401);
  console.log('PASS: the actual Edge checkout still rejects invalid modes and missing authentication before provider/database operations');
  await compile('supabase/functions/stripe-webhook/index.ts', edgeFixtures);
  assert.equal((await handler(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }))).status, 400);
  assert.equal(signatureCalls, 0);
  const savedLogError = console.error;
  console.error = () => {};
  try {
    for (const thrown of [failure, 'fictional non-Error rejection']) {
      failure = thrown;
      const result = await handler(new Request('https://fixture.invalid', { method: 'POST', headers: { 'stripe-signature': 'fictional-signature' }, body: '{ "fictional": true }\n' }));
      assert.equal(result.status, 400);
      assert.ok((await result.text()).includes(thrown instanceof Error ? thrown.message : 'Unknown error'));
    }
  } finally { console.error = savedLogError; }
  assert.equal(signatureCalls, 2);
  console.log('PASS: the actual Edge webhook preserves raw-body signature validation and rejects errors without fulfillment');

  let notify, observed, disconnected = 0;
  replaceGlobal('IntersectionObserver', class {
    constructor(callback) { notify = callback; }
    observe(element) { observed = element; }
    disconnect() { disconnected++; }
  });
  const perf = await compile('src/lib/performance.ts', { react: hookSource });
  resetHooks();
  const ref = { current: {} };
  assert.equal(render(() => perf.useIntersectionObserver(ref)), false);
  assert.equal(observed, ref.current);
  notify([{ isIntersecting: true }]);
  assert.equal(render(() => perf.useIntersectionObserver(ref)), true);
  unmount();
  assert.equal(disconnected, 1);
  console.log('PASS: the actual intersection hook updates visibility and disconnects its observer');

  // The current hero preloads and decodes a second keyed layer before fading,
  // rather than immediately swapping an image on an interval.
  const timeouts = new Map(), frames = new Map();
  let timerId = 0, resolveDecode;
  const fakeImage = { classList:{contains:name=>name==='hero-desktop-image'}, naturalWidth:1920,
    decode:()=>new Promise(resolve=>{resolveDecode=resolve;}) };
  const layer = {querySelectorAll:()=>[fakeImage]};
  const setTimer=(fn,ms)=>{timeouts.set(++timerId,{fn,ms});return timerId;};
  const tickTimer=ms=>{const pair=[...timeouts].find(([,v])=>v.ms===ms);assert.ok(pair,'Expected timer '+ms);timeouts.delete(pair[0]);pair[1].fn();};
  const tickFrame=()=>{const pair=[...frames][0];assert.ok(pair);frames.delete(pair[0]);pair[1]();};
  replaceGlobal('Image',class {});
  replaceGlobal('window',{setTimeout:setTimer,clearTimeout:id=>timeouts.delete(id),
    requestAnimationFrame:fn=>{frames.set(++timerId,fn);return timerId;},cancelAnimationFrame:id=>frames.delete(id),
    matchMedia:query=>({matches:query==='(min-width: 768px)'})});
  const Hero = (await compile('src/components/Hero.tsx', {
    react: hookSource, 'react-router-dom': 'export const useNavigate=()=>()=>{};',
  })).default;
  resetHooks();
  const draw=()=>render(Hero,tree=>{const incoming=nodes(tree).find(e=>e.props['data-hero-state']==='incoming');if(incoming?.ref)incoming.ref.current=layer;});
  let tree=draw();
  const findLayer=state=>nodes(tree).find(e=>e.props['data-hero-state']===state);
  const initial=findLayer('current').props['data-hero-title'];
  assert.equal(findLayer('incoming'),undefined);
  tickTimer(8000);tree=draw();
  const next=findLayer('incoming').props['data-hero-title'];
  assert.notEqual(next,initial);
  assert.equal(findLayer('current').props['data-hero-title'],initial);
  assert.equal(findLayer('incoming').props.style.opacity,0,'Incoming image must remain hidden until decoded');
  const other=nodes(tree).find(e=>e.type==='button'&&e.props['aria-label']?.startsWith('Show ')&&![initial,next].some(t=>e.props['aria-label']==='Show '+t));
  assert.ok(other);other.props.onClick();tree=draw();
  assert.equal(findLayer('incoming').props['data-hero-title'],next,'Overlapping transitions must be ignored');
  resolveDecode();await Promise.resolve();await Promise.resolve();
  tickFrame();tree=draw();assert.equal(findLayer('incoming').props.style.opacity,0);
  tickFrame();tree=draw();assert.equal(findLayer('incoming').props.style.opacity,1);
  tickTimer(1000);tree=draw();
  assert.equal(findLayer('current').props['data-hero-title'],next);
  assert.equal(findLayer('incoming'),undefined);
  unmount();assert.equal(timeouts.size,0);assert.equal(frames.size,0);
  console.log('PASS: the actual hero keeps the current image until decoding and two animation frames, rejects overlapping transitions, then promotes the decoded layer and clears timers');
  console.log('9 application-quality regression scenarios passed. No connected service was called.');
} finally {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  await rm(directory, { recursive: true, force: true });
}
