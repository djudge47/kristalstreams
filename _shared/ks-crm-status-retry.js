const cancelled = () => new DOMException('Check cancelled.', 'AbortError');

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(cancelled());
    const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); reject(cancelled()); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

function retryDelay(response, payload, now) {
  const header = response.headers.get('Retry-After')?.trim();
  const raw = payload?.retryAfterSeconds;
  const bodySeconds = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null;
  const headerSeconds = header && /^\d+$/.test(header) ? Number(header)
    : header && Number.isFinite(Date.parse(header)) ? Math.max(0, (Date.parse(header) - now()) / 1000) : null;
  const seconds = Math.max(5, bodySeconds ?? 0, headerSeconds ?? 0,
    bodySeconds === null && headerSeconds === null ? 30 : 0);
  // Never shorten a provider/server-requested delay to fit the UI's limit.
  return seconds > 60 ? null : Math.ceil(seconds) * 1000 + 250;
}

// Individual, read-only status checks only. The API's own cooldown remains authoritative.
export async function checkCrmStatus({ customerId, getToken, signal, onWait = () => {},
  fetchImpl = fetch, wait = sleep, now = Date.now, timeoutMs = 45000 }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal.aborted) throw cancelled();
    onWait(null);
    const request = new AbortController();
    const stop = () => request.abort();
    signal.addEventListener('abort', stop, { once: true });
    const timeout = setTimeout(stop, timeoutMs);
    let response, payload;
    try {
      const token = await getToken();
      if (signal.aborted) throw cancelled();
      if (request.signal.aborted) throw new Error('The status check timed out. Try again shortly.');
      if (!token) throw new Error('Please sign in again to your admin account.');
      response = await fetchImpl(`/api/ks-roomba-crm?view=customer-status&customerId=${encodeURIComponent(customerId)}`, {
        method: 'GET', cache: 'no-store', signal: request.signal,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      payload = await response.json().catch(() => null);
      if (signal.aborted) throw cancelled();
      if (request.signal.aborted) throw new Error('The status check timed out. Try again shortly.');
    } catch (error) {
      if (signal.aborted) throw cancelled();
      if (request.signal.aborted) throw new Error('The status check timed out. Try again shortly.');
      throw error;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
    }
    if (response.status !== 429) return { response, payload };
    const delay = retryDelay(response, payload, now);
    if (attempt === 2 || delay === null) throw new Error('XUI is still busy. No saved records changed. Please try again later.');
    onWait(Math.ceil(delay / 1000));
    await wait(delay, signal);
  }
  throw new Error('XUI status could not be checked.');
}
