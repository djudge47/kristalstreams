import Stripe from 'stripe';
import {createHash} from 'node:crypto';
import {liveCredentialEnabled} from '../payment-release/_server/ks-verified-live-credential.js';
import {openStreamingLogin,loginEncryptionKey} from '../payment-release/_server/ks-live-login-envelope.js';
import {createLiveBindingReader} from '../payment-release/_server/ks-preview-payment-adapter.js';
import {validatePaidSession} from '../payment-release/_server/ks-payment-validation.js';
import {verifySettledPaidIntent} from '../payment-release/_server/ks-paid-settlement.js';
import {verifiedCheckoutIntent} from './ks-checkout-intent.js';

const project='https://jvmaliylbifeboxavrox.supabase.co';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const lineId=v=>typeof v==='string'&&/^[1-9]\d{0,14}$/.test(v);
const sessionId=v=>typeof v==='string'&&v.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(v);
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const originAllow=new Set(['https://kristalstream.com','https://www.kristalstream.com']);
export function originalLoginRecoveryEnabled(env,now=Date.now){
 const expiry=Date.parse(env.KS_CRM_RECOVERY_UNTIL||'');
 return env.VERCEL_ENV==='production'&&env.KS_LIVE_RUNTIME_ENABLED==='true'&&liveCredentialEnabled(env)
  &&env.VITE_SUPABASE_URL===project&&uuid(env.KS_LIVE_OPERATOR_ID)&&lineId(env.KS_CRM_RECOVERY_LINE_ID)
  &&Number.isFinite(expiry)&&expiry>now()&&expiry<=now()+48*60*60*1000;
}
// An explicitly scoped, short-lived administrator recovery of the ORIGINAL
// generated player credential, not the user's website password. Stripe reads
// and the existing verified paid-login RPC are reused; no XUI request or write.
export function createAdminOriginalLoginRecovery({env=process.env,createClient,now=Date.now,
 stripeFactory=key=>new Stripe(key,{timeout:15000,maxNetworkRetries:0}),
 bindingFactory=createLiveBindingReader,verifyIntent=verifiedCheckoutIntent}={}){
 return async(req,res)=>{
  for(const [k,v] of Object.entries({'Cache-Control':'private, no-store, max-age=0','Vary':'Authorization','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}))res.setHeader(k,v);
  const fail=(status,error)=>res.status(status).json({error});
  if(!originalLoginRecoveryEnabled(env,now))return fail(404,'Original login recovery is not enabled.');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return fail(405,'Method not allowed.');}
  if(!originAllow.has(req.headers?.origin)||!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return fail(403,'Recovery not authorized.');
  if(Object.keys(req.query||{}).join(',')!=='view'||req.query.view!=='original-login-recovery'||!req.body||Array.isArray(req.body)||Object.keys(req.body).sort().join(',')!=='confirmation,customerId'
    ||!uuid(req.body.customerId)||req.body.confirmation!=='SHOW ORIGINAL STREAMING LOGIN')return fail(400,'Choose a saved paid customer and confirm recovery.');
  const token=typeof req.headers?.authorization==='string'&&req.headers.authorization.length<=8192&&/^Bearer ([^\s]+)$/.exec(req.headers.authorization)?.[1];
  if(!token)return fail(401,'Sign in to your administrator account.');
  let stage='configuration';
  try{
   if(!env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY||! /^(sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''))throw Error();
   stage='administrator';
   const auth=createClient(project,env.VITE_SUPABASE_ANON_KEY,{...options,global:{headers:{Authorization:'Bearer '+token}}});
   const {data,error}=await auth.auth.getUser(token),u=data?.user;
   if(error||!uuid(u?.id))return fail(401,'Sign in again to your administrator account.');
   if(u.id!==env.KS_LIVE_OPERATOR_ID||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||u.email?.trim().toLowerCase()!=='djudge47@gmail.com'
      ||u.banned_until&&Date.parse(u.banned_until)>now())return fail(403,'Recovery not authorized.');
   stage='customer';
   const {data:c,error:ce}=await auth.from('iptv_customers').select('id,external_id,source,username').eq('id',req.body.customerId).maybeSingle();
   if(ce||c?.id!==req.body.customerId||String(c.external_id)!==env.KS_CRM_RECOVERY_LINE_ID||c.source!=='roomba_live_paid')return fail(404,'Original login recovery is not enabled for this record.');
   const admin=createClient(project,env.SUPABASE_SERVICE_ROLE_KEY,options);
   // The protected billing/attempt tables deliberately deny service-role SELECT.
   // Use the existing owner reference, exact portal link and globally singular
   // Stripe payment reference. The existing verified login RPC independently
   // checks the private billing, fulfillment, attempt and payment identities.
   stage='portal_binding';
   const portal=async()=>{
    const {data:k,error}=await admin.from('ks_crm_portal_links').select('customer_id,user_id,external_id').eq('customer_id',c.id).maybeSingle();
    if(error||k?.customer_id!==c.id||!uuid(k.user_id)||String(k.external_id)!==String(c.external_id))throw Error();
    return k;
   };
   const k=await portal();
   stage='login_reference';
   const {data:ref,error:refError}=await admin.rpc('ks_find_live_login_reference',{p_owner:k.user_id});
   if(refError||ref?.accountId!==k.user_id||!sessionId(ref.reference))throw Error();
   const b={user_id:k.user_id,checkout_session_id:ref.reference};
   // Query by reference alone, not customer, so a duplicate reference cannot
   // be silently hidden by filtering to the requested customer.
   stage='payment_binding';
   const paymentRow=async()=>{
    const {data:v,error}=await admin.from('iptv_payments').select('id,customer_id,reference,amount,payment_status,payment_method').eq('reference',b.checkout_session_id).maybeSingle();
    if(error||!uuid(v?.id)||v.customer_id!==c.id||v.reference!==b.checkout_session_id||v.payment_status!=='paid'||v.payment_method!=='stripe_checkout'||!Number.isFinite(Number(v.amount))||Number(v.amount)<=0)throw Error();
    return v;
   };
   const receipt=await paymentRow();
   stage='checkout_binding';
   const binding=await bindingFactory(admin).load(b.checkout_session_id);
   if(binding?.userId!==b.user_id||binding.sessionId!==b.checkout_session_id||binding.livemode!==true||Number(receipt.amount)!==binding.cents/100)throw Error();
   const stripe=stripeFactory(env.STRIPE_SECRET_KEY);
   const verifyPayment=async()=>{
    const s=await stripe.checkout.sessions.retrieve(b.checkout_session_id,{expand:['payment_intent.latest_charge']});
    const p=validatePaidSession(s,true,b.user_id);verifySettledPaidIntent(s,p,true);
    if(s.client_reference_id!==b.user_id||p.sessionId!==b.checkout_session_id||p.tier!==binding.tier||p.connections!==binding.connections||p.cents!==binding.cents||p.days!==binding.days||p.interval!==binding.interval)throw Error();
    const i=await verifyIntent(s,{admin,environment:'production',live:true},b.user_id);
    if(i.kind!=='new_service'||i.newServiceAttested!==true||i.receiptOnly!==true||i.sessionId!==p.sessionId||i.userId!==b.user_id)throw Error();
    return p;
   };
   stage='stripe_payment';
   const p=await verifyPayment();
   stage='verified_login_rpc';
   const {data:r,error:re}=await admin.rpc('ks_read_verified_live_login',{p_owner:b.user_id,p_session:b.checkout_session_id,p_intent:p.intentId,p_amount:p.cents,p_tier:p.tier,p_connections:p.connections,p_reveal:true});
   if(re||r?.accountId!==b.user_id||r.reference!==b.checkout_session_id||!uuid(r.attemptId)||r.state!=='credentials_ready'||!Number.isFinite(Date.parse(r.expiresAt))||Date.parse(r.expiresAt)<=now()||!/^[a-f0-9]{64}$/.test(r.usernameHash||''))throw Error();
   stage='payment_revalidation';
   const fresh=await verifyPayment();
   const [freshPortal,freshReceipt]=await Promise.all([portal(),paymentRow()]);
   if(freshPortal.user_id!==b.user_id||freshReceipt.id!==receipt.id||Number(freshReceipt.amount)!==p.cents/100)throw Error();
   if(fresh.intentId!==p.intentId||!originalLoginRecoveryEnabled(env,now)||!env.KS_LIVE_LOGIN_ENCRYPTION_KEY||!env.KS_LIVE_LOGIN_KEY_ID
    ||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LOGIN_ENCRYPTION_KEY||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LIVE_APPROVAL_KEY)throw Error();
   stage='envelope';
   const keys={KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID};loginEncryptionKey(keys);
   const login=openStreamingLogin(r.envelope,{environment:'production',ownerId:b.user_id,sessionId:b.checkout_session_id,attemptId:r.attemptId},keys);
   if(createHash('sha256').update(login.username).digest('hex')!==r.usernameHash||login.username!==c.username||Date.parse(r.expiresAt)<=now())throw Error();
   // Revalidate the actual administrator session just before release.
   stage='session_revalidation';
   const check=await auth.auth.getUser(token);
   if(check.error||check.data?.user?.id!==u.id||check.data.user.is_anonymous!==false||check.data.user.email?.trim().toLowerCase()!=='djudge47@gmail.com'||!Number.isFinite(Date.parse(check.data.user.email_confirmed_at))||check.data.user.banned_until&&Date.parse(check.data.user.banned_until)>now()||!originalLoginRecoveryEnabled(env,now))return fail(403,'Recovery not authorized.');
   console.info('ks_original_streaming_login_recovery_completed');
   return res.status(200).json({customerId:c.id,lineId:String(c.external_id),original:true,login});
  }catch{console.warn('ks_original_login_recovery_failed',{stage});return fail(503,'Original login could not be verified. No customer or payment records were changed.');}
 };
}
