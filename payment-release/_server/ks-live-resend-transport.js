import {liveEmailEnabled} from './ks-live-confirmation-sender.js';
// Fixed HTTPS endpoint; no generic mail relay and no automatic retry.
export function createLiveResendTransport({env={},fetchImpl=fetch}={}){
 return async({payload,idempotencyKey}={})=>{
  if(!liveEmailEnabled(env)||!/^re_[A-Za-z0-9_-]{12,256}$/.test(env.KS_LIVE_RESEND_API_KEY||'')||!/^ks-live-confirmation\/v1\/cs_live_[A-Za-z0-9]+$/.test(idempotencyKey||'')||idempotencyKey.length>256||payload?.from!=='Kristal Streams <noreply@kristalstream.com>'||payload.subject!=='Your Kristal Streams service is ready'||!Array.isArray(payload.to)||payload.to.length!==1||typeof payload.to[0]!=='string'||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.to[0])||Object.keys(payload).sort().join(',')!=='from,subject,text,to'||typeof payload.text!=='string'||payload.text.length>2048||!payload.text.includes('https://www.kristalstream.com/dashboard'))throw Error('live_email_locked');
  try{
   const r=await fetchImpl('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.KS_LIVE_RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
   if(!r.ok){await r.body?.cancel().catch(()=>{});throw Error('email_uncertain');}
   const v=await r.json();if(typeof v?.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(v.id))throw Error('email_uncertain');
   return {id:v.id};
  }catch{throw Error('email_uncertain');}
 };
}
