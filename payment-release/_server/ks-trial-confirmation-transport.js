// Accept only database-prepared, verified-owner notifications. Never send a streaming password.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAIL=/^[^\s@\x00-\x1f<>]+@[^\s@\x00-\x1f<>]+\.[^\s@\x00-\x1f<>]+$/;
export function createTrialConfirmationTransport(options={}){return createTransport(options,false);}
export function createPublicTrialConfirmationTransport(options={}){return createTransport(options,true);}
function createTransport({env={},request=globalThis.fetch,now=Date.now}={},publicTrial){
 const enabled=()=>env.VERCEL_ENV==='production'&&(publicTrial?env.KS_PUBLIC_TRIAL_RUNTIME_ENABLED==='true'&&env.KS_PUBLIC_TRIAL_EMAIL_ENABLED==='true':env.KS_SELF_SERVICE_TRIAL_ENABLED==='true'&&env.KS_TRIAL_EMAIL_ENABLED==='true');
 const page=publicTrial?'free-trial':'trial-pilot';
 return async function sendPreparedNotification(record){
  if(!enabled()||typeof request!=='function'||!env.KS_LIVE_RESEND_API_KEY)throw Error('trial_email_locked');
  const {attemptId,recipient,expiresAt,firstAttemptAt,state}=record||{};
  const current=now(),exp=Date.parse(expiresAt),first=Date.parse(firstAttemptAt);
  if(state!=='prepared' || !UUID.test(attemptId||'') || typeof recipient!=='string'||recipient.length>254||!MAIL.test(recipient)||!Number.isFinite(exp)||exp<=current||exp>current+37*3600000||!Number.isFinite(first)||first>current||current-first>=23*3600000)throw Error('trial_email_invalid_or_expired');
  const body={from:'Kristal Streams <noreply@kristalstream.com>',to:[recipient],subject:'Your Kristal Streams trial is ready',text:'Your 36-hour trial is ready. Sign in at https://www.kristalstream.com/'+page+' for your streaming login and device setup instructions. Trial expires: '+new Date(exp).toISOString()+'.'};
  try {
   const res=await request('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+env.KS_LIVE_RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'ks-trial-confirmation/v1/'+attemptId},body:JSON.stringify(body)});
   if(!res.ok)throw Error('pending');
   const result=await res.json();
   if(!UUID.test(result?.id||''))throw Error('pending');
   return {state:'accepted',providerMessageId:result.id};
  }catch{throw Error('trial_email_pending');}
 };
}

