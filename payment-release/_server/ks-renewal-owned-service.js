import { PaymentError } from '../../_server/ks-payment-validation.js';

const project = 'https://jvmaliylbifeboxavrox.supabase.co';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const unavailable = () => new PaymentError(503, 'Linked service verification is unavailable. Try again later.');
const unavailableService = () => new PaymentError(409, 'The selected service requires review before renewal.');
const sameDate = (a,b) => Number.isFinite(Date.parse(a)) && Date.parse(a) === Date.parse(b);
const crmCols = 'id,external_id,username,trial,source,payment_status,package_name,connections_allowed,monthly_price,expiration_at';

// A bounded owner-scoped lookup using the already-installed private RPC.
// PostgreSQL UUIDs sort by their 128-bit integer value. The predecessor
// cursor lets the RPC return the selected service first, if it is eligible;
// no scan of a customer's other services or broad CRM query is required.
function previousUuid(value) {
  const n = BigInt('0x' + value.replaceAll('-', ''));
  if (n === 0n) return null;
  const h = (n - 1n).toString(16).padStart(32, '0');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}

export function createOwnedRenewalServiceResolver({ admin, user, now = Date.now } = {}) {
  if (admin?.supabaseUrl !== project || typeof admin.rpc !== 'function' || typeof admin.from !== 'function'
    || !uuid(user?.id) || user.is_anonymous !== false || typeof user.email !== 'string'
    || !user.email.trim() || !Number.isFinite(Date.parse(user.email_confirmed_at))) throw unavailable();
  const owner = user.id, email = user.email.trim().toLowerCase(), confirmed = user.email_confirmed_at;
  return async ({ userId, customerId } = {}) => {
    if (userId !== owner || !uuid(customerId)) throw unavailableService();
    const lookup = async () => {
      const {data,error} = await admin.rpc('ks_checkout_services_snapshot', {
        p_user: owner, p_email: email, p_after: previousUuid(customerId),
      });
      const checked = Date.parse(data?.checkedAt), at = now();
      if (error || data?.accountId !== owner || !Number.isSafeInteger(at)
        || !Number.isFinite(checked) || checked > at + 5000 || at - checked >= 30000
        || !Array.isArray(data.services) || data.services.length > 51) throw unavailable();
      const selected = data.services[0];
      if (selected?.customerId !== customerId) throw unavailableService();
      if (data.services.filter(s => s?.customerId === customerId).length !== 1
        || typeof selected.username !== 'string' || !selected.username
        || !Number.isInteger(selected.connections) || selected.connections < 1 || selected.connections > 5
        || !Number.isFinite(Date.parse(selected.expiresAt))) throw unavailable();
      return {customerId,username:selected.username,connections:selected.connections,expiresAt:selected.expiresAt};
    };
    const first = await lookup();
    const { data:link, error:linkError } = await admin.from('ks_crm_portal_links')
      .select('user_id,customer_id,external_id,email_at_link,confirmed_at_link')
      .eq('user_id',owner).eq('customer_id',customerId).maybeSingle();
    if (linkError) throw unavailable();
    if (link?.user_id !== owner || link.customer_id !== customerId || link.email_at_link !== email
      || !sameDate(link.confirmed_at_link,confirmed) || !Number.isSafeInteger(link.external_id)
      || link.external_id <= 0) throw unavailableService();
    const {data:c,error:crmError} = await admin.from('iptv_customers').select(crmCols)
      .eq('id',customerId).eq('external_id',link.external_id).maybeSingle();
    if (crmError) throw unavailable();
    if (c?.id !== customerId || c.external_id !== link.external_id || c.trial !== false
      || c.username !== first.username || c.connections_allowed !== first.connections
      || !sameDate(c.expiration_at,first.expiresAt) || Date.parse(c.expiration_at) <= now()
      || (typeof c.source === 'string' && c.source.startsWith('roomba_preview'))
      || c.payment_status === 'preview_test') throw unavailableService();
    // Reconfirm Auth and link eligibility after the isolated CRM read.
    const second = await lookup();
    if (JSON.stringify(first) !== JSON.stringify(second)) throw unavailableService();
    // Deliberate projection: no password, email, raw record or provider secret.
    return {userId:owner,approved:true,customer:{
      id:c.id,external_id:c.external_id,username:c.username,trial:c.trial,source:c.source,
      payment_status:c.payment_status,package_name:c.package_name,connections_allowed:c.connections_allowed,
      monthly_price:c.monthly_price,expiration_at:c.expiration_at,
    }};
  };
}
