import {createLiveBindingReader} from './ks-preview-payment-adapter.js';
import {verifiedCheckoutIntent} from '../../_server/ks-checkout-intent.js';
import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
const sid=v=>typeof v==='string'&&v.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(v);
export function paymentStatusEnabled(env){return env.VERCEL_ENV==='production'&&env.KS_LIVE_PAYMENT_STATUS_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false';}
export function createLivePaymentStatus({env={},auth,admin,stripe,loadBinding=createLiveBindingReader(admin).load,verifyIntent=verifiedCheckoutIntent}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Authorization');res.setHeader('Referrer-Policy','no-referrer');
  const reply=(status,value)=>res.status(status).json(value);
  if(!paymentStatusEnabled(env))return reply(503,{code:'status_locked'});
  if(req.method!=='POST')return reply(405,{code:'method_not_allowed'});
  if(!['https://kristalstream.com','https://www.kristalstream.com'].includes(req.headers?.origin)||!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(403,{code:'status_denied'});
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&/^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1];
  if(!token)return reply(401,{code:'sign_in_required'});
  const id=req.body?.sessionId;
  if(!req.body||Object.keys(req.body).join(',')!=='sessionId'||!sid(id))return reply(400,{code:'invalid_reference'});
  try{
   const {data,error}=await auth.auth.getUser(token),u=data?.user;
   if(error||!u?.id||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at)))return reply(401,{code:'sign_in_required'});
   const b=await loadBinding(id);
   if(!b||b.userId!==u.id||b.sessionId!==id||b.livemode!==true)return reply(404,{code:'status_unavailable'});
   const s=await stripe.checkout.sessions.retrieve(id,{expand:['payment_intent.latest_charge']});
   if(s?.id!==id||s.livemode!==true||s.client_reference_id!==u.id||s.metadata?.user_id!==u.id)return reply(404,{code:'status_unavailable'});
   if(s.payment_status!=='paid')return reply(200,{reference:id,state:'payment_unconfirmed'});
   const p=validatePaidSession(s,true,u.id);verifySettledPaidIntent(s,p,true);
   if(p.tier!==b.tier||p.connections!==b.connections||p.cents!==b.cents||p.days!==b.days||p.interval!==b.interval)throw Error('binding');
   const intent=await verifyIntent(s,{admin,environment:'production',live:true},u.id);
   if(intent.kind!=='new_service'||intent.newServiceAttested!==true||intent.receiptOnly!==true||intent.sessionId!==id||intent.userId!==u.id)throw Error('intent');
   const {data:r,error:e}=await admin.rpc('ks_read_verified_live_payment_status',{p_owner:u.id,p_session:id,p_intent:p.intentId,p_amount:p.cents,p_tier:p.tier,p_connections:p.connections});
   if(e||r?.accountId!==u.id||r.reference!==id||!['receipt_pending','awaiting_activation','requires_review','setup_complete'].includes(r.state))throw Error('status');
   return reply(200,{reference:id,state:r.state});
  }catch{return reply(503,{code:'status_requires_review'});}
 };
}
