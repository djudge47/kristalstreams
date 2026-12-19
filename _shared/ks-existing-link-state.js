import {portalUuid,readCustomerCrm} from './ks-customer-crm.js';

// Read the same authenticated, owner-scoped record as the dashboard. A missing
// or invalid response is not evidence that an account needs a new link.
export async function readExistingLinkState({accountId,getSession,readService,signal}) {
  try {
    if (!portalUuid(accountId)||signal.aborted) return 'unavailable';
    const {data,error}=await getSession();
    const session=data?.session;
    if (signal.aborted||error||session?.user?.id!==accountId||!session.access_token) return 'unavailable';
    const response=await readService(session.access_token,signal);
    if (signal.aborted||!response?.ok) return 'unavailable';
    const payload=await response.json();
    if (signal.aborted) return 'unavailable';
    return readCustomerCrm(payload,accountId).services.length?'linked':'unlinked';
  } catch { return 'unavailable'; }
}

export const connectAnotherSubscription = search => search==='?additional=1';

// Only an explicit additional-service request reopens the form for a linked
// account. It must still pass the existing server-side ownership verification.
export function existingLinkDestination(state,search='') {
  if (state==='unavailable') return '/dashboard';
  if (state==='linked'&&!connectAnotherSubscription(search)) return '/dashboard';
  return '/existing-customers/connect'+(connectAnotherSubscription(search)?'?additional=1':'');
}
