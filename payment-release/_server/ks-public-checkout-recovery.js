// Server-only reconciliation. No Stripe creation, expiration, cancellation,
// payment or provider operation is performed here. Unknown evidence stays held.
import {retailPlans} from '../../_shared/ks-retail-pricing.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const sessionId=v=>typeof v==='string'&&/^cs_live_[A-Za-z0-9]+$/.test(v);
export class ExpiredUnpaidCheckout extends Error{
 constructor(requestId,reference){super('Previous checkout expired unpaid.');this.status=409;this.requestId=requestId;this.reference=reference;}
}
export function provesExpiredUnpaid(row,s,now){
 const p=retailPlans[row?.tier],m=s?.metadata;
 return !!(p&&uuid(row.user_id)&&uuid(row.request_id)&&sessionId(row.checkout_session_id)
  &&Number.isInteger(row.connections)&&row.connections>=1&&row.connections<=5
  &&row.amount_cents===p.prices[row.connections-1]&&row.duration_days===p.days
  &&typeof row.customer_email==='string'&&Number.isSafeInteger(row.created_epoch)
  &&Number.isSafeInteger(row.expires_epoch)&&row.expires_epoch===row.created_epoch+3600
  &&row.expires_epoch<=Math.floor(now/1000)
  &&s?.id===row.checkout_session_id&&s.object==='checkout.session'&&s.livemode===true
  &&s.status==='expired'&&s.payment_status==='unpaid'&&s.mode==='payment'
  &&s.payment_intent===null&&s.subscription===null&&s.after_expiration===null
  &&s.recovered_from===null&&s.payment_link===null&&s.invoice===null
  &&s.expires_at===row.expires_epoch&&s.client_reference_id===row.user_id
  &&s.customer_email===row.customer_email&&s.currency==='usd'
  &&s.amount_subtotal===row.amount_cents&&s.amount_total===row.amount_cents
  &&m?.user_id===row.user_id&&m.checkout_request_id===row.request_id
  &&m.purchase_kind==='new_service'&&m.checkout_binding_version==='1'
  &&m.plan===row.tier&&m.interval===p.interval&&m.price===String(row.amount_cents/100)
  &&m.connections===String(row.connections)&&m.duration_days===String(row.duration_days));
}
export async function recoverPublicCheckout({admin,stripe,userId,requestId,now=Date.now}){
 if(!uuid(userId)||!uuid(requestId)||typeof stripe?.checkout?.sessions?.retrieve!=='function')throw Error('checkout_recovery_unavailable');
 const {data,error}=await admin.rpc('ks_public_checkout_recovery_candidates',{p_user_id:userId,p_request_id:requestId});
 if(error||!data||!Array.isArray(data.candidates)||data.candidates.length>3)throw Error('checkout_recovery_unavailable');
 if(data.released!==null){
  if(data.released?.request_id!==requestId||!sessionId(data.released.checkout_session_id))throw Error('checkout_recovery_unavailable');
  throw new ExpiredUnpaidCheckout(requestId,data.released.checkout_session_id);
 }
 // Bounded server-only sweep prevents an absent customer's abandoned session
 // from permanently taking capacity. No customer receives another owner's data.
 // Stop on a read error, leaving all unverified holds unchanged.
 for(const row of data.candidates){
  if(!uuid(row?.user_id)||!uuid(row?.request_id)||!sessionId(row?.checkout_session_id))throw Error('checkout_recovery_unavailable');
  const session=await stripe.checkout.sessions.retrieve(row.checkout_session_id);
  const checkedAt=now();
  if(!provesExpiredUnpaid(row,session,checkedAt))continue;
  const released=await admin.rpc('ks_release_expired_public_checkout',{p_user_id:row.user_id,p_request_id:row.request_id,
    p_session_id:row.checkout_session_id,p_verified_at:new Date(checkedAt).toISOString()});
  if(released.error||released.data?.request_id!==row.request_id||released.data?.checkout_session_id!==row.checkout_session_id)throw Error('checkout_recovery_unavailable');
  if(row.user_id===userId&&row.request_id===requestId)throw new ExpiredUnpaidCheckout(requestId,row.checkout_session_id);
 }
}
