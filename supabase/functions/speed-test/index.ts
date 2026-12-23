const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Apikey, X-Client-Info',
  'Cache-Control': 'no-store, no-transform',
};
const limit = 1024 * 1024;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: {...headers, 'Content-Type': 'application/json'} });
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
  const type = new URL(req.url).searchParams.get('type');
  if (type === 'download' && req.method === 'GET') {
    const bytes = new Uint8Array(limit);
    for (let i = 0; i < bytes.length; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
    return new Response(bytes, {headers: {...headers, 'Content-Type': 'application/octet-stream'}});
  }
  if (type === 'upload' && req.method === 'POST') {
    if (!req.body) return json({error:'Missing test data'}, 400);
    const reader = req.body.getReader();
    let size = 0;
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) { await reader.cancel(); return json({error:'Test data too large'}, 413); }
      }
    } finally { reader.releaseLock(); }
    return size === limit ? json({size,received:true}) : json({error:'Unexpected test data size'},400);
  }
  return json({error:'Invalid test request'},400);
});
