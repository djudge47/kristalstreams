import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
import {verifiedCheckoutIntent} from '../../_server/ks-checkout-intent.js';
import {buildPaidPlanMapping,validateMappedPackage} from '../../_server/ks-roomba-plan-mapping.js';
import {creditUnits} from '../../_server/ks-paid-approval.js';
// Read-only preflight. No dispatch, reservation, credential creation, email or write RPC.
export function createLiveProvisioningReview({admin,payments,provider,now=Date.now}={}){
 return async function review({sessionId,ownerId}={}){
  if(!/^cs_live_[A-Za-z0-9]+$/.test(sessionId||'')||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId||''))throw Error('invalid_live_order');
  const session=await payments.retrieve(sessionId,{expand:['payment_intent.latest_charge']});
  const payment=validatePaidSession(session,true,ownerId);
  if(payment.sessionId!==sessionId||session.client_reference_id!==ownerId)throw Error('payment_identity_changed');
  verifySettledPaidIntent(session,payment,true);
  const intent=await verifiedCheckoutIntent(session,{admin,environment:'production',live:true},ownerId);
  if(intent.kind!=='new_service'||intent.newServiceAttested!==true||intent.receiptOnly!==true)throw Error('new_service_binding_required');
  const cols='checkout_session_id,payment_intent_id,user_id,livemode,tier,connections,duration_days,amount_cents,currency';
  const read=async(table,extra)=>{const {data,error}=await admin.from(table).select(cols+extra).eq('checkout_session_id',sessionId).maybeSingle();if(error||!data)throw Error('paid_order_missing');return data;};
  const r=await read('ks_payment_receipts',',activated,expires_at,recorded_at');
  const q=await read('ks_setup_order_queue',',fulfillment_status,queued_at');
  const expected={checkout_session_id:sessionId,payment_intent_id:payment.intentId,user_id:ownerId,livemode:true,tier:payment.tier,connections:payment.connections,duration_days:payment.days,amount_cents:payment.cents,currency:'usd'};
  if(Object.entries(expected).some(([k,v])=>r[k]!==v||q[k]!==v)||r.activated!==false||r.expires_at!==null||q.fulfillment_status!=='awaiting_activation'||!Number.isFinite(Date.parse(r.recorded_at))||Date.parse(intent.capturedAt)>Date.parse(r.recorded_at))throw Error('receipt_queue_requires_review');
  const route=await admin.rpc('ks_paid_order_route_candidate',{p_session:sessionId});
  const d=route.data;
  if(route.error||d?.checkout_session_id!==sessionId||d.payment_intent_id!==payment.intentId||d.user_id!==ownerId||d.livemode!==true||d.request_kind!=='new_service'||d.destination!=='new_service_review'||d.reason!=='new_service_requested'||d.customer_id!==null||d.external_id!==null)throw Error('order_requires_manual_review');
  const a=await admin.auth.admin.getUserById(ownerId);
  const u=a.data?.user;
  if(a.error||u?.id!==ownerId||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||typeof u.email!=='string'||!u.email)throw Error('confirmed_customer_required');
  const p=await admin.from('profiles').select('id,email').eq('id',ownerId).maybeSingle();
  if(p.error||p.data?.id!==ownerId||typeof p.data.email!=='string'||p.data.email.toLowerCase()!==u.email.toLowerCase())throw Error('customer_profile_mismatch');
  // Existing conservative check is read-only and excludes prior website/CRM/trial access.
  // Its success does NOT grant live execution permission.
  const eligibility=await admin.rpc('ks_assert_preview_new_customer',{p_user_id:ownerId});
  if(eligibility.error||eligibility.data!==true)throw Error('existing_service_requires_review');
  const snapshot=await provider.snapshot();
  const current=now();
  if(!Number.isFinite(snapshot?.checkedAt)||snapshot.checkedAt>current||current-snapshot.checkedAt>30000||!/^[1-9]\d{0,14}$/.test(String(snapshot.account?.id)))throw Error('fresh_provider_snapshot_required');
  const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snapshot.checkedAt).toISOString(),packages:snapshot.packages});
  const entry=mapping.entries.find(v=>v.tier===payment.tier&&v.connections===payment.connections);
  const selected=validateMappedPackage(entry,snapshot.packages.find(v=>v.id===entry?.provider.id));
  const cost=creditUnits(selected.credits),balance=creditUnits(snapshot.account.credits);
  if(cost<=0n||balance<cost)throw Error('insufficient_credits');
  return {state:'eligible_for_review',readOnly:true,mayDispatch:false,approvalIssued:false,paymentWrites:0,databaseWrites:0,providerWrites:0,sessionId,ownerId,paymentIntentId:payment.intentId,tier:payment.tier,amountCents:payment.cents,resellerId:String(snapshot.account.id),bouquetIds:selected.bouquetIds,packageId:selected.id,packageMonths:selected.duration.count,connections:selected.maxConnections,packageFingerprint:entry.provider.fingerprint,creditCostUnits:String(cost),availableCreditUnits:String(balance)};
 };
}
