// Navigation only: no account identity, credentials or authorization is stored.
import { EXISTING_SERVICE_LINK_PATH } from './ks-existing-service-link.js';

export const EXISTING_CUSTOMERS_PATH = '/existing-customers';
export const EXISTING_CUSTOMER_CONNECT_PATH = '/existing-customers/connect';
export const EXISTING_CUSTOMER_LOGIN_PATH = '/login?existing=1';
export const EXISTING_CUSTOMER_REGISTER_PATH = '/register?existing=1';
export const EXISTING_CUSTOMER_VERIFY_PATH = '/verify-email?existing=1';

const key = 'ks-existing-service-return-v1';
const maxAge = 24 * 60 * 60 * 1000;

export function existingCustomerIntent(search = '', from) {
  if (from !== undefined && from !== null) return from === EXISTING_SERVICE_LINK_PATH || from === EXISTING_CUSTOMER_CONNECT_PATH;
  const query = new URLSearchParams(search);
  return [...query.keys()].length === 1 && query.get('existing') === '1';
}

export function rememberExistingCustomerReturn(storage, now = Date.now()) {
  try { storage.setItem(key, String(now)); } catch { /* optional browser hint */ }
}

export function clearExistingCustomerReturn(storage) {
  try { storage.removeItem(key); } catch { /* optional browser hint */ }
}

export function pendingExistingCustomerReturn(storage, now = Date.now()) {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return false;
    const at = Number(raw);
    if (Number.isSafeInteger(at) && at > 0 && at <= now && now - at <= maxAge) return true;
    storage.removeItem(key);
  } catch { /* storage unavailable */ }
  return false;
}

// Explicit navigation wins. The caller still validates the destination with loginDestination.
export function loginContinuation(from, search, existingPending, trialPending) {
  // Old connect and ticket bookmarks now return to the dashboard, not a separate workflow.
  if (existingCustomerIntent(search, from)) return '/dashboard';
  if (from !== undefined && from !== null) return from;
  if (trialPending) return '/free-trial';
  return existingPending ? '/dashboard' : undefined;
}

export function suppressInstallPrompt(pathname, search = '') {
  const path = pathname.replace(/\/+$/, '') || '/';
  return ['/existing-customers', '/existing-customers/connect', '/dashboard', '/login', '/register', '/verify-email', '/forgot-password', '/reset-password'].includes(path)
    || (path === '/client/support/new' && search === '?request=link-service');
}

