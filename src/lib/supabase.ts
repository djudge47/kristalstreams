import { createClient } from '@supabase/supabase-js';
import { isRecoveryProgrammingPatch } from '../../_shared/ks-programming-config.js';

const configuredUrl = 'https://jvmaliylbifeboxavrox.supabase.co';
const configuredAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp2bWFsaXlsYmlmZWJveGF2cm94Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDY4OTI1OTYsImV4cCI6MjA2MjQ2ODU5Nn0._Ovok_k91_J2I4A5juSLfI7wuagGGI4bXuuAKBTsuvc';
// Recovery Preview: permit authentication, reads and narrowly scoped CRM contact/device edits.
const recoveryCustomerFields = new Set(['customer_name','email','phone','device_name','device_type','device_notes','notes']);
const isRecoveryCustomerPatch = async (request: Request, url: URL) => {
  if (request.method !== 'PATCH' || url.pathname !== '/rest/v1/iptv_customers') return false;
  if (Array.from(url.searchParams.keys()).sort().join(',') !== 'id,select' || url.searchParams.get('select') !== 'id' ||
      !/^eq\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.searchParams.get('id') || '')) return false;
  try {
    const body = await request.clone().json();
    return !!body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length > 0 &&
      Object.entries(body).every(([key,value]) => recoveryCustomerFields.has(key) && (value === null || typeof value === 'string'));
  } catch { return false; }
};

const isWebsitePasswordUpdate = async (request: Request) => {
  try {
    const body = await request.clone().json();
    return !!body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every(key => key === 'password' || (['code_challenge','code_challenge_method'].includes(key) && body[key] === null)) && typeof body.password === 'string' && body.password.length >= 8;
  } catch { return false; }
};
const isRecoveryProfileInsert = async (request: Request, url: URL) => {
  if (request.method !== 'POST' || url.pathname !== '/rest/v1/profiles' || url.searchParams.toString()) return false;
  try {
    const body = await request.clone().json();
    return !!body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).sort().join(',') === 'email,id' &&
      typeof body.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id) &&
      typeof body.email === 'string' && body.email.length <= 254;
  } catch { return false; }
};

const isRecoverySupportInsert = async (request: Request, url: URL) => {
  if (request.method === 'PATCH' && url.pathname === '/rest/v1/support_tickets') {
    if (Array.from(url.searchParams.keys()).sort().join(',') !== 'id,select' || url.searchParams.get('select') !== 'id,status,updated_at' || !/^eq\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(url.searchParams.get('id')||'')) return false;
    try { const b=await request.clone().json(); return !!b && !Array.isArray(b) && Object.keys(b).join(',')==='status' && ['open','pending','resolved','closed'].includes(b.status); } catch { return false; }
  }
  if (request.method !== 'POST') return false;
  const ticket = url.pathname === '/rest/v1/support_tickets';
  const reply = url.pathname === '/rest/v1/ticket_replies';
  if (!ticket && !reply) return false;
  const expected = ticket ? 'id,user_id,subject,description,status,priority,category,created_at' : 'id,ticket_id,user_id,message,is_staff,delivery_status,created_at';
  if (Array.from(url.searchParams.keys()).join(',') !== 'select' || url.searchParams.get('select') !== expected) return false;
  const uuid = (x:unknown) => typeof x === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
  const bounded = (x:unknown,n:number) => typeof x === 'string' && x.trim().length > 0 && x.length <= n;
  try {
    const b = await request.clone().json();
    if (!b || typeof b !== 'object' || Array.isArray(b) || !uuid(b.user_id)) return false;
    return ticket ? Object.keys(b).sort().join(',') === 'category,description,priority,status,subject,user_id' &&
      b.status === 'open' && ['low','normal','high'].includes(b.priority) && ['Technical Issue','Billing','Account','Streaming','Content','Other'].includes(b.category) && bounded(b.subject,200) && bounded(b.description,12000) :
      Object.keys(b).sort().join(',') === 'is_staff,message,ticket_id,user_id' && typeof b.is_staff === 'boolean' && uuid(b.ticket_id) && bounded(b.message,4000);
  } catch { return false; }
};

const isSlideMutation = (method: string, url: URL) => {
  if (url.pathname !== '/rest/v1/slides' || url.searchParams.get('select') !== 'id') return false;
  const keys = Array.from(url.searchParams.keys()).sort().join(',');
  if (method === 'POST') return keys === 'select';
  return ['PATCH', 'DELETE'].includes(method) && keys === 'id,select' &&
    /^eq\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(url.searchParams.get('id') || '');
};

// Allow only a signup-confirmation resend to the official website callback.
const isSignupVerificationResend = async (request: Request, url: URL) => {
  if (request.method !== 'POST' || url.pathname !== '/auth/v1/resend') return false;
  const allowedParams = new Set(['redirect_to']);
  if (Array.from(url.searchParams.keys()).some(key => !allowedParams.has(key))) return false;
  if (url.searchParams.getAll('redirect_to').length !== 1) return false;
  try {
    const callback = new URL(url.searchParams.get('redirect_to') || '');
    if (callback.origin !== 'https://www.kristalstream.com' || callback.pathname !== '/login' || callback.hash || callback.username || callback.password) return false;
    // Supabase PKCE can append a flow ID to the callback.
    if (Array.from(callback.searchParams.keys()).some(key => key !== 'sb_flow_id')) return false;
    const body = await request.clone().json();
    return body?.type === 'signup' && typeof body.email === 'string' && body.email.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) &&
      Object.keys(body).every(key => ['email','type','gotrue_meta_security','code_challenge','code_challenge_method'].includes(key));
  } catch { return false; }
};

const recoveryFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const allowedAuth = (url.pathname === '/auth/v1/token' && method === 'POST' && ['password','refresh_token','pkce'].includes(url.searchParams.get('grant_type') || '')) ||
    (url.pathname === '/auth/v1/user' && method === 'GET') ||
    (url.pathname === '/auth/v1/logout' && method === 'POST') ||
    (['/auth/v1/signup','/auth/v1/recover'].includes(url.pathname) && method === 'POST') ||
    (url.pathname === '/auth/v1/user' && method === 'PUT' && await isWebsitePasswordUpdate(request)) ||
    await isSignupVerificationResend(request, url);
  const allowedRead = url.pathname.startsWith('/rest/v1/') && !url.pathname.startsWith('/rest/v1/rpc/') && ['GET','HEAD'].includes(method);
  if (url.origin !== 'https://jvmaliylbifeboxavrox.supabase.co' || !(allowedAuth || allowedRead || isSlideMutation(method, url) || (url.pathname === '/functions/v1/recovery-support-notifications' && method === 'POST') || (url.pathname === '/functions/v1/resend-email' && ['GET','POST'].includes(method)) || await isRecoverySupportInsert(request,url) || await isRecoveryProfileInsert(request,url) || await isRecoveryCustomerPatch(request,url) || await isRecoveryProgrammingPatch(request,url))) {
    return new Response(JSON.stringify({message:'Unavailable in restricted recovery Preview'}), {status:403,headers:{'Content-Type':'application/json'}});
  }
  return fetch(request, {redirect:'error'});
};


export const speedTestPublicKey = configuredAnonKey;
export const hasSupabaseConfig = Boolean(configuredUrl && configuredAnonKey);

const supabaseUrl = configuredUrl || 'https://preview-placeholder.supabase.co';
const supabaseAnonKey = configuredAnonKey || 'preview-placeholder-key';

if (!hasSupabaseConfig) {
  console.warn('Supabase preview variables are missing. Public pages will load, but account features are unavailable in this preview.');
}


 // Recovery-only read route. Publishable key; never a service-role key.
export const readRecoveryCrmService = (token: string, query: URLSearchParams, signal: AbortSignal) => {
  const url = new URL('/functions/v1/recovery-crm-service-read', supabaseUrl);
  url.search = query.toString();
  return fetch(url, {method:'GET',cache:'no-store',signal,redirect:'error',headers:{apikey:supabaseAnonKey,Authorization:`Bearer ${token}`,Accept:'application/json'}});
};

export const requestRecoveryPortalLink = (token: string, body: unknown, signal: AbortSignal) => fetch(new URL('/functions/v1/recovery-crm-portal-link',supabaseUrl), {method:'POST',cache:'no-store',signal,redirect:'error',headers:{apikey:supabaseAnonKey,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: hasSupabaseConfig,
    autoRefreshToken: hasSupabaseConfig,
    detectSessionInUrl: hasSupabaseConfig,
    flowType: 'pkce',
    storage: window.localStorage,
    storageKey: 'supabase.auth.token',
  },
  global: {
    fetch: recoveryFetch,
    headers: {
      'X-Client-Info': 'supabase-js@2.x',
    },
  },
  db: {
    schema: 'public',
  },
  realtime: {
    params: {
      eventsPerSecond: 2,
    },
  },
});

// A password check must never replace the website's persisted account session.
export const createPasswordVerificationClient = () => {
  if (!hasSupabaseConfig) throw new Error('Website account services are unavailable.');
  return createClient(supabaseUrl, supabaseAnonKey, {
    global: { fetch: recoveryFetch },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'ks-password-verification',
    },
  });
};

export const invokeGeneralChat = async (
  body: { message: string; conversationHistory: { role: 'user' | 'assistant'; content: string }[] },
  ownerId: string | null,
  signal: AbortSignal,
) => {
  if (!hasSupabaseConfig || signal.aborted) throw new Error('Chat unavailable.');
  const { data, error } = await supabase.auth.getSession();
  if (signal.aborted || error || (data.session?.user.id ?? null) !== ownerId) throw new Error('Chat account changed.');
  // Pin the request's identity, including public/anon requests, so an SDK
  // token refresh or account switch cannot send old context as the next user.
  return supabase.functions.invoke('ai-chat', {
    body,
    headers: { Authorization: `Bearer ${data.session?.access_token ?? supabaseAnonKey}` },
  });
};

supabase.auth.onAuthStateChange((event) => {
  if (import.meta.env.DEV) {
    console.log('Auth state changed:', event);
  }
});

export const checkSupabaseConnection = async (retries = 3, initialDelay = 1000) => {
  if (!hasSupabaseConfig) return false;

  let attempt = 0;
  while (attempt < retries) {
    try {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, initialDelay * Math.pow(2, attempt)));
      }

      const { error } = await supabase.auth.getSession();
      if (error) throw error;
      return true;
    } catch (error) {
      attempt += 1;
      if (import.meta.env.DEV) {
        console.warn(`Supabase connection attempt ${attempt} failed:`, error);
      }
    }
  }

  return false;
};

const initializeSupabase = async () => {
  if (!hasSupabaseConfig) {
    window.dispatchEvent(new CustomEvent('supabase:configurationMissing'));
    return;
  }

  try {
    const connected = await checkSupabaseConnection();
    window.dispatchEvent(new CustomEvent(connected ? 'supabase:connected' : 'supabase:connectionFailed'));
  } catch (error) {
    window.dispatchEvent(new CustomEvent('supabase:error', { detail: error }));
  }
};

if (typeof window !== 'undefined') {
  window.setTimeout(initializeSupabase, 0);
}

export const getConnectionStatus = async () => checkSupabaseConnection(1);

