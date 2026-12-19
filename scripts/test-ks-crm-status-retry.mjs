import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCrmStatus } from '../_shared/ks-crm-status-retry.js';

const reply = (status, body = {}, headers = {}) => new Response(JSON.stringify(body), { status, headers });
function fixture(replies, options = {}) {
  const controller = new AbortController(), requests = [], waits = [], progress = [];
  let tokens = 0;
  const check = () => checkCrmStatus({ customerId: 'fixture/id', signal: controller.signal,
    getToken: async () => { tokens++; return 'fixture-token'; },
    fetchImpl: async (url, init) => { requests.push({ url, init }); return replies.shift(); },
    wait: async ms => { waits.push(ms); }, onWait: seconds => progress.push(seconds), ...options,
  });
  return { check, controller, requests, waits, progress, tokens: () => tokens };
}

test('successful read-only check makes one request and leaves payload unchanged', async () => {
  const payload = { mode: 'read-only', databaseWrites: false, line: { identityCheck: 'paid-line-binding' } };
  const f = fixture([reply(200, payload)]);
  assert.deepEqual((await f.check()).payload, payload);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, '/api/ks-roomba-crm?view=customer-status&customerId=fixture%2Fid');
  assert.equal(f.requests[0].init.method, 'GET');
  assert.equal(f.requests[0].init.cache, 'no-store');
  assert.equal(f.requests[0].init.headers.Authorization, 'Bearer fixture-token');
  assert.deepEqual(f.waits, []);
});

test('cooldown automatically retries after the longer of header and body', async () => {
  const f = fixture([reply(429, { retryAfterSeconds: 30 }, { 'Retry-After': '20' }), reply(200)]);
  assert.equal((await f.check()).response.status, 200);
  assert.deepEqual(f.waits, [30250]);
  assert.deepEqual(f.progress, [null, 31, null]);
  assert.equal(f.tokens(), 2);
});

test('retry honors HTTP-date and defaults safely when timing is missing', async () => {
  const now = () => Date.parse('2026-12-18T00:00:00Z');
  const f = fixture([reply(429, {}, { 'Retry-After': 'Fri, 18 Dec 2026 00:00:40 GMT' }), reply(429), reply(200)], { now });
  await f.check();
  assert.deepEqual(f.waits, [40250, 30250]);
});

test('pending request with one-second retry delay gets breathing room', async () => {
  const f = fixture([reply(429, { retryAfterSeconds: 1 }), reply(200)]);
  await f.check();
  assert.deepEqual(f.waits, [5250]);
});

test('permanent cooldown stops after two retries', async () => {
  const f = fixture([reply(429), reply(429), reply(429), reply(200)]);
  await assert.rejects(f.check(), /XUI is still busy/);
  assert.equal(f.requests.length, 3);
  assert.equal(f.waits.length, 2);
});

test('long server delay is not shortened or retried', async () => {
  const f = fixture([reply(429, { retryAfterSeconds: 61 }), reply(200)]);
  await assert.rejects(f.check(), /XUI is still busy/);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(f.waits, []);
});

for (const status of [400, 401, 403, 404, 409, 500, 502, 503, 504]) {
  test(`HTTP ${status} (including upstream provider rate limits) is never retried`, async () => {
    const f = fixture([reply(status, { reason: 'rate_limited' }), reply(200)]);
    assert.equal((await f.check()).response.status, status);
    assert.equal(f.requests.length, 1);
    assert.deepEqual(f.waits, []);
  });
}

test('cancellation during cooldown prevents any retry', async () => {
  const f = fixture([reply(429), reply(200)], { onWait: seconds => { if (seconds !== null) f.controller.abort(); } });
  await assert.rejects(f.check(), { name: 'AbortError' });
  assert.equal(f.requests.length, 1);
});

test('cancellation while a fetch is running is propagated', async () => {
  const f = fixture([], { fetchImpl: async (_url, { signal }) => {
    f.controller.abort();
    assert.equal(signal.aborted, true);
    throw new DOMException('Aborted', 'AbortError');
  } });
  await assert.rejects(f.check(), { name: 'AbortError' });
});

test('request timeout is not retried and is not mistaken for cancellation', async () => {
  let calls = 0;
  const f = fixture([], { timeoutMs: 5, fetchImpl: async (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  } });
  await assert.rejects(f.check(), /timed out/);
  assert.equal(calls, 1);
  assert.equal(f.controller.signal.aborted, false);
});

test('missing session never sends a request', async () => {
  const f = fixture([], { getToken: async () => null });
  await assert.rejects(f.check(), /sign in again/);
  assert.equal(f.requests.length, 0);
});

test('network error is not retried', async () => {
  let calls = 0;
  const f = fixture([], { fetchImpl: async () => { calls++; throw new Error('Network unavailable'); } });
  await assert.rejects(f.check(), /Network unavailable/);
  assert.equal(calls, 1);
});
