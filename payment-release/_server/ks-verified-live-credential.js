import {paidChoiceProductionEnabled} from './ks-paid-choice-production-gates.js';
import {createHash} from 'node:crypto';
import {openPaidChoiceAttemptLogin,openProductionPaidChoiceAttemptLogin} from './ks-paid-choice-activation-reservation-rehearsal.js';
import {openStreamingLogin,loginEncryptionKey} from './ks-live-login-envelope.js';
import {createLiveBindingReader} from './ks-preview-payment-adapter.js';
import {verifiedCheckoutIntent} from '../../_server/ks-checkout-intent.js';
import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const sid=v=>typeof v==='string'&&v.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(v);
export function liveCredentialEnabled(env){return env.VERCEL_ENV==='production'&&env.KS_LIVE_CREDENTIAL_ENABLED==='true'&&env.KS_LIVE_PAYMENT_STATUS_ENABLED==='true'&&env.KS_LIVE_PAYMENTS_ENABLED==='false';}
// No registered production endpoint. Payment settlement and completed billing are
// rechecked on each explicit read; the live encryption key never falls back.
function readerCore({env={},auth,admin,stripe,loadBinding=createLiveBindingReader(admin).load,verifyIntent=verifiedCheckoutIntent,now=Date.now,paidChoiceRehearsal=false,paidChoiceProduction=false}={}){
 const mixed=paidChoiceProduction||paidChoiceRehearsal;
 const enabled=()=>liveCredentialEnabled(env)&&(!paidChoiceProduction||paidChoiceProductionEnabled(env))&&(!paidChoiceRehearsal||(env.KS_PAID_CHOICE_REHEARSAL==='fixture-only'&&env.KS_PAID_CHOICE_ENABLED!=='true'));
 return async(req,res)=>{
  for(const [k,v] of Object.entries({'Cache-Control':'private, no-store, max-age=0','Vary':'Authorization','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}))res.setHeader(k,v);
  const fail=code=>res.status(code).json({error:'Streaming login unavailable.'});
  if(!enabled())return fail(404);
  if(!['GET','POST'].includes(req.method))return fail(405);
  const reveal=req.method==='POST',src=reveal?req.body:(req.query||{}),discovery=!reveal&&Object.keys(src).length===0;
  if(!src||(!discovery&&(Object.keys(src).join(',')!=='sessionId'||!sid(src.sessionId))))return fail(400);
  if(reveal&&(!['https://kristalstream.com','https://www.kristalstream.com'].includes(req.headers?.origin)||!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||'')))return fail(403);
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&/^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1];if(!token)return fail(401);
  try{
   const {data,error}=await auth.auth.getUser(token),u=data?.user;
   if(error||!uuid(u?.id)||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||typeof u.email!=='string'||!u.email.trim()||(u.banned_until&&Date.parse(u.banned_until)>now()))return fail(401);
   if(discovery){const {data:r,error:e}=await admin.rpc('ks_find_live_login_reference',{p_owner:u.id});if(e)throw Error();if(r===null)return fail(404);if(r.accountId!==u.id||!sid(r.reference))throw Error();return res.status(200).json({accountId:u.id,reference:r.reference});}
   const id=src.sessionId,b=await loadBinding(id);
   if(!b||b.userId!==u.id||b.sessionId!==id||b.livemode!==true)return fail(404);
   const verifyPayment=async()=>{
    const s=await stripe.checkout.sessions.retrieve(id,{expand:['payment_intent.latest_charge']});
    const p=validatePaidSession(s,true,u.id);verifySettledPaidIntent(s,p,true);
    if(s.client_reference_id!==u.id||p.sessionId!==id||p.tier!==b.tier||p.connections!==b.connections||p.cents!==b.cents||p.days!==b.days||p.interval!==b.interval)throw Error();
    const intent=await verifyIntent(s,{admin,environment:'production',live:true},u.id);
    if(intent.kind!=='new_service'||intent.newServiceAttested!==true||intent.receiptOnly!==true||intent.sessionId!==id||intent.userId!==u.id)throw Error();
    return p;
   };
   const p=await verifyPayment();
   const {data:r,error:e}=await admin.rpc(mixed?'ks_read_verified_paid_choice_login':'ks_read_verified_live_login',{p_owner:u.id,p_session:id,p_intent:p.intentId,p_amount:p.cents,p_tier:p.tier,p_connections:p.connections,p_reveal:reveal});
   if(e)throw Error();if(r===null)return fail(404);
   if(r.accountId!==u.id||r.reference!==id||!uuid(r.attemptId)||r.state!=='credentials_ready'||!Number.isFinite(Date.parse(r.expiresAt))||Date.parse(r.expiresAt)<=now()||r.email!==u.email.trim().toLowerCase()||Date.parse(r.confirmedAt)!==Date.parse(u.email_confirmed_at)||!/^[a-f0-9]{64}$/.test(r.usernameHash||''))throw Error();
   const output={accountId:u.id,reference:id,expiresAt:r.expiresAt,ready:true};
   if(!reveal){if(Object.hasOwn(r,'envelope'))throw Error();return res.status(200).json(output);}
   const fresh=await verifyPayment();if(fresh.intentId!==p.intentId||!enabled())throw Error();
   if(!env.KS_LIVE_LOGIN_ENCRYPTION_KEY||!env.KS_LIVE_LOGIN_KEY_ID||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LOGIN_ENCRYPTION_KEY||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LIVE_APPROVAL_KEY)throw Error();
   const keys={KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID};loginEncryptionKey(keys);
   let login;
   if(mixed&&r.envelope?.version===2){
    if(r.ownerId!==u.id||r.sessionId!==id||r.paymentIntentId!==p.intentId)throw Error();
    login=(paidChoiceProduction?openProductionPaidChoiceAttemptLogin:openPaidChoiceAttemptLogin)(r,env);
   }else login=openStreamingLogin(r.envelope,{environment:'production',ownerId:u.id,sessionId:id,attemptId:r.attemptId},keys);
   if(createHash('sha256').update(login.username).digest('hex')!==r.usernameHash||Date.parse(r.expiresAt)<=now())throw Error();
   return res.status(200).json({...output,login});
  }catch{return fail(503);}
 };
}


// Legacy factory stays version 1; explicit mixed factory checks independent gate.
export function createVerifiedLiveCredentialReader(deps={}){return readerCore({...deps,paidChoiceRehearsal:false,paidChoiceProduction:false});}
export function createVerifiedPaidChoiceCredentialReaderRehearsal(deps={}){return readerCore({...deps,paidChoiceRehearsal:true,paidChoiceProduction:false});}

export function createProductionPaidChoiceCredentialReader(deps={}){return readerCore({...deps,paidChoiceRehearsal:false,paidChoiceProduction:true});}
