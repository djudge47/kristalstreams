// Status-only lookup for service provisioned by Kristal Streams. The immutable
// paid binding identifies the provider line even after a provider-side rename.
// Never use this shortcut for renewals, comparisons, writes or credential reveal.
const validId=v=>typeof v==='string'&&/^[1-9]\d{0,14}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
// Only a confirmed database privilege denial permits the status-only caller
// to use the original, stricter live reseller + exact saved username check.
// An absent or inconsistent binding must still fail closed.
export class PaidLineBindingPermissionDenied extends Error {
 constructor(){super('paid_line_binding_permission_denied');}
}
export async function loadPaidLineStatusBinding(store,customer){
 if(customer?.source!=='roomba_live_paid'||!uuid(customer.id)||!validId(String(customer.external_id)))throw Error('paid_line_binding_unavailable');
 const one=async(table,columns,field,value)=>{
  const {data,error}=await store.from(table).select(columns).eq(field,value).maybeSingle();
  if(error?.code==='42501')throw new PaidLineBindingPermissionDenied();
  if(error||!data)throw Error('paid_line_binding_unavailable');
  return data;
 };
 const b=await one('ks_live_billing_bindings','attempt_id,checkout_session_id,payment_intent_id,user_id,customer_id','customer_id',customer.id);
 if(b.customer_id!==customer.id||!uuid(b.attempt_id)||!uuid(b.user_id)||!/^cs_live_[A-Za-z0-9]+$/.test(b.checkout_session_id||'')||!/^pi_[A-Za-z0-9]+$/.test(b.payment_intent_id||''))throw Error('paid_line_binding_unavailable');
 const [a,k]=await Promise.all([
  one('ks_live_provisioning_attempts','attempt_id,checkout_session_id,payment_intent_id,user_id,provider_line_id,reseller_id,state','attempt_id',b.attempt_id),
  one('ks_crm_portal_links','customer_id,user_id,external_id','customer_id',customer.id)
 ]);
 if(a.attempt_id!==b.attempt_id||a.checkout_session_id!==b.checkout_session_id||a.payment_intent_id!==b.payment_intent_id||a.user_id!==b.user_id||a.state!=='credentials_ready'||
    a.provider_line_id!==String(customer.external_id)||!validId(a.reseller_id)||k.customer_id!==customer.id||k.user_id!==b.user_id||String(k.external_id)!==a.provider_line_id)throw Error('paid_line_binding_unavailable');
 return Object.freeze({lineId:a.provider_line_id,resellerId:a.reseller_id});
}
