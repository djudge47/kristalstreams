import {validatePaidSession} from './ks-payment-validation.js';
import {verifySettledPaidIntent} from './ks-paid-settlement.js';
import {loginEncryptionKey} from './ks-login-envelope.js';

const target='https://jvmaliylbifeboxavrox.supabase.co';
const owner='8406dc70-5e46-4202-ada6-05dd2a77aa59';
const request='bd67fcaa-e2f3-42d8-916e-19fd41bc57bf';
const readHeaders={'Cache-Control':'private, no-store','Vary':'Authorization','X-Content-Type-Options':'nosniff'};
const denied=()=>({status:403,body:{error:'Administrator authorization required.'}});
const unavailable=()=>({status:503,body:{error:'Readiness unavailable. No account was created.',mayDispatch:false}});
export function createReadinessWorker({env=process.env,fetcher=fetch}={}){
 const call=(url,headers,method='GET',body)=>fetcher(url,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(12000)});
 const ready=async(token)=>{
   const r=await call(target+'/rest/v1/rpc/ks_saved_worker_readiness',{apikey:env.VITE_SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},'POST','{}');
   if(!r.ok){await r.body?.cancel();return null;}
   return r.json();
 };
 const safeState=d=>d?.mode==='read-only'&&d.sandboxOrderReady===true&&d.executionEnabled===false&&d.providerWrites===0&&d.protectedStorageInstalled===true&&d.authorizationCount===0&&d.attemptCount===0;
 return async({method,authorization})=>{
  if(env.VERCEL_ENV!=='preview')return {status:404,body:{error:'Unavailable.'}};
  if(method!=='GET')return {status:405,body:{error:'Method not allowed.'}};
  const token=typeof authorization==='string'&&authorization.length<10000&&/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(authorization)?.[1];
  if(!token)return {status:401,body:{error:'Sign in required.'}};
  if(env.VITE_SUPABASE_URL?.replace(/\/$/,'')!==target||!env.VITE_SUPABASE_ANON_KEY)return unavailable();
  try {
   const gate=await ready(token);
   if(!gate)return denied();
   if(!safeState(gate))return unavailable();
   const key=env.SUPABASE_SERVICE_ROLE_KEY,stripe=env.STRIPE_SANDBOX_SECRET_KEY;
   if(!key||typeof stripe!=='string'||!/^[sr]k_test_[A-Za-z0-9]+$/.test(stripe))return unavailable();
   loginEncryptionKey(env);
   const headers={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
   const q=new URL(target+'/rest/v1/ks_checkout_requests');
   for(const [k,v] of Object.entries({select:'checkout_session_id,user_id,request_id,kind,livemode,tier,connections,amount_cents',user_id:'eq.'+owner,request_id:'eq.'+request,limit:'2'}))q.searchParams.set(k,v);
   const qr=await call(q,headers);if(!qr.ok)return unavailable();
   const orders=await qr.json(),o=orders?.[0];
   if(!Array.isArray(orders)||orders.length!==1||o.user_id!==owner||o.request_id!==request||o.kind!=='new_service'||o.livemode!==false||o.tier!=='bronze'||o.connections!==1||o.amount_cents!==2000||!/^cs_test_[A-Za-z0-9]+$/.test(o.checkout_session_id))return unavailable();
   const u=new URL(target+'/rest/v1/ks_payment_receipts');
   for(const [k,v] of Object.entries({select:'checkout_session_id,payment_intent_id,user_id,tier,connections,amount_cents,livemode,activated',checkout_session_id:'eq.'+o.checkout_session_id,user_id:'eq.'+owner,limit:'2'}))u.searchParams.set(k,v);
   const rr=await call(u,headers);if(!rr.ok)return unavailable();
   const receipts=await rr.json(),r=receipts?.[0];
   if(!Array.isArray(receipts)||receipts.length!==1||r.checkout_session_id!==o.checkout_session_id||r.user_id!==owner||r.livemode!==false||r.activated!==false||r.tier!=='bronze'||r.connections!==1||r.amount_cents!==2000)return unavailable();
   const su=new URL('https://api.stripe.com/v1/checkout/sessions/'+o.checkout_session_id);
   su.searchParams.append('expand[]','payment_intent.latest_charge');
   const sr=await call(su,{Authorization:'Bearer '+stripe});
   if(!sr.ok)return unavailable();
   const s=await sr.json(),p=validatePaidSession(s,false,owner);
   verifySettledPaidIntent(s,p,false);
   if(p.sessionId!==r.checkout_session_id||p.intentId!==r.payment_intent_id||s.metadata.checkout_request_id!==request||s.metadata.purchase_kind!=='new_service')return unavailable();
   if(!safeState(await ready(token)))return unavailable();
   return {status:200,body:{mode:'read-only',administratorVerified:true,sandboxOrderReady:true,sandboxSettlementVerified:true,encryptionKeyAvailable:true,executionEnabled:false,mayDispatch:false,providerWrites:0,databaseWrites:0,paymentWrites:0}};
  }catch{return unavailable();}
 };
}
export function createReadinessHandler(deps){
 const run=createReadinessWorker(deps);
 return async(req,res)=>{
  for(const [k,v] of Object.entries(readHeaders))res.setHeader(k,v);
  if(req.method!=='GET')res.setHeader('Allow','GET');
  const out=await run({method:req.method,authorization:req.headers?.authorization});
  return res.status(out.status).json(out.body);
 };
}
