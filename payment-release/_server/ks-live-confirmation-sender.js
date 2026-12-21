import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
// No registered route or scheduler. Production delivery is separately gated.
function senderCore({enabled,production=false,admin,send,payments,now=Date.now}={}){
 return async(session)=>{
  let stage='input';
  const fail=status=>{
   if(production&&['requires_review','retry_notification_only'].includes(status)){try{console.warn('KS confirmation '+stage+' '+status);}catch{/* diagnostics must not change the result */}}
   return {status};
  };
  if(!enabled())return fail('locked');
  if(typeof session!=='string'||session.length>200||!/^cs_live_[A-Za-z0-9]+$/.test(session))return fail('invalid');
  try{
   let paid;
   if(production){
    stage='initial_payment';
    const raw=await payments.retrieve(session,{expand:['payment_intent.latest_charge']});
    paid=validatePaidSession(raw,true);verifySettledPaidIntent(raw,paid,true);
    if(paid.sessionId!==session||raw.client_reference_id!==paid.userId)return fail('requires_review');
   }
   stage='prepare_outbox';
   const {data:r,error}=await admin.rpc(production?'ks_prepare_verified_live_confirmation':'ks_prepare_live_confirmation',production?{p_session:session,p_owner:paid.userId,p_intent:paid.intentId,p_amount:paid.cents,p_tier:paid.tier,p_connections:paid.connections}:{p_session:session});
   if(error)throw Error('prepare_failed');
   if(['not_ready','requires_review','sent'].includes(r?.status))return fail(r.status);
   stage='prepared_payload';
   const p=r?.payload,started=Date.parse(r?.firstAttemptAt);
   if(r?.status!=='prepared'||r.reference!==session||typeof r.recipient!=='string'||r.recipient.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.recipient)
     ||!Number.isFinite(started)||started>now()||now()-started>=23*3600000
     ||!p||Object.keys(p).sort().join(',')!=='from,subject,text,to'||p.from!=='Kristal Streams <noreply@kristalstream.com>'
     ||!Array.isArray(p.to)||p.to.length!==1||p.to[0]!==r.recipient||p.subject!=='Your Kristal Streams service is ready'
     ||typeof p.text!=='string'||p.text.length>2048||!p.text.includes('https://www.kristalstream.com/dashboard'))return fail('requires_review');
   if(production){
    stage='prepared_binding';
    if(r.ownerId!==paid.userId||r.paymentIntentId!==paid.intentId||r.amountCents!==paid.cents)return fail('requires_review');
    stage='fresh_payment';
    const raw=await payments.retrieve(session,{expand:['payment_intent.latest_charge']});
    const fresh=validatePaidSession(raw,true,paid.userId);verifySettledPaidIntent(raw,fresh,true);
    if(fresh.sessionId!==session||raw.client_reference_id!==paid.userId||fresh.intentId!==paid.intentId||fresh.cents!==paid.cents||fresh.tier!==paid.tier||fresh.connections!==paid.connections||!enabled())return fail('requires_review');
   }
   stage='transport';
   const result=await send({payload:p,idempotencyKey:'ks-live-confirmation/v1/'+session});
   if(typeof result?.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(result.id))throw Error('not_confirmed');
   stage='save_acknowledgement';
   const saved=await admin.rpc('ks_finish_live_confirmation',{p_session:session,p_email_id:result.id});
   if(saved.error||saved.data?.status!=='sent'||saved.data.reference!==session)throw Error('receipt_not_saved');
   return fail('sent');
  }catch{return fail('retry_notification_only');}
 };
}

export function createLiveConfirmationSender({env={},...deps}={}){return senderCore({...deps,enabled:()=>env.VERCEL_ENV==='preview'&&env.KS_LIVE_EMAIL_SIMULATION==='true'});}
export function liveEmailEnabled(env){return env.VERCEL_ENV==='production'&&env.KS_LIVE_EMAIL_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false';}
export function createProductionConfirmationSender({env={},...deps}={}){return senderCore({...deps,production:true,enabled:()=>liveEmailEnabled(env)});}

