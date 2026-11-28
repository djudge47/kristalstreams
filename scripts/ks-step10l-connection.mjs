// Preview-only diagnostic. No provider transport, no writes to any remote service.
import {mkdir,writeFile} from 'node:fs/promises';
import {loginEncryptionKey,generateStreamingLogin,sealStreamingLogin,openStreamingLogin} from '../_server/ks-login-envelope.js';
import {validatePaidSession} from '../_server/ks-payment-validation.js';
import {verifySettledPaidIntent} from '../_server/ks-paid-settlement.js';
import {randomUUID} from 'node:crypto';
const target='https://jvmaliylbifeboxavrox.supabase.co';
const owner='8406dc70-5e46-4202-ada6-05dd2a77aa59';
const request='bd67fcaa-e2f3-42d8-916e-19fd41bc57bf';
const env=process.env;
const result={environment:env.VERCEL_ENV==='preview'?'preview':'wrong',supabaseUrlMatches:false,anonymousGatewayDenied:false,savedOrderRead:false,sandboxStripeKey:false,sandboxSettlementVerified:false,encryptionKeyAvailable:false,encryptionRoundTrip:false,providerWrites:0,databaseWrites:0,paymentWrites:0,mayDispatch:false};
const get=async(url,headers,method='GET',body)=>fetch(url,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(12000)});
try{
 if(result.environment!=='preview')throw Error('preview_only');
 result.supabaseUrlMatches=env.VITE_SUPABASE_URL?.replace(/\/$/,'')===target;
 if(result.supabaseUrlMatches&&env.VITE_SUPABASE_ANON_KEY){
   try{const key=env.VITE_SUPABASE_ANON_KEY;
   const r=await get(target+'/rest/v1/rpc/ks_saved_worker_readiness',{apikey:key,'Content-Type':'application/json'},'POST','{}');
   result.anonymousGatewayDenied=[401,403].includes(r.status);await r.body?.cancel();}catch{}
 }
 let receipt;
 if(result.supabaseUrlMatches&&env.SUPABASE_SERVICE_ROLE_KEY){
  try{
   const key=env.SUPABASE_SERVICE_ROLE_KEY;const h={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
   const url=new URL(target+'/rest/v1/ks_checkout_requests');url.searchParams.set('select','checkout_session_id,user_id,request_id,kind,livemode,tier,connections,amount_cents');url.searchParams.set('user_id','eq.'+owner);url.searchParams.set('request_id','eq.'+request);url.searchParams.set('limit','2');
   const r=await get(url,h);if(!r.ok)throw Error('read');const rows=await r.json();
   if(rows.length!==1||rows[0].user_id!==owner||rows[0].request_id!==request||rows[0].kind!=='new_service'||rows[0].livemode!==false||rows[0].tier!=='bronze'||rows[0].connections!==1||rows[0].amount_cents!==2000||!/^cs_test_[A-Za-z0-9]+$/.test(rows[0].checkout_session_id))throw Error('binding');
   const u=new URL(target+'/rest/v1/ks_payment_receipts');u.searchParams.set('select','checkout_session_id,payment_intent_id,user_id,tier,connections,amount_cents,livemode,activated');u.searchParams.set('checkout_session_id','eq.'+rows[0].checkout_session_id);u.searchParams.set('user_id','eq.'+owner);u.searchParams.set('limit','2');const rr=await get(u,h);if(!rr.ok)throw Error('receipt');const a=await rr.json();if(a.length!==1||a[0].livemode!==false||a[0].activated!==false||a[0].amount_cents!==2000||a[0].tier!=='bronze'||a[0].connections!==1||a[0].user_id!==owner)throw Error('receipt');receipt=a[0];result.savedOrderRead=true;
  }catch{}
 }
 const stripe=env.STRIPE_SANDBOX_SECRET_KEY||env.STRIPE_SECRET_KEY;
 result.sandboxStripeKey=typeof stripe==='string'&&/^[sr]k_test_[A-Za-z0-9]+$/.test(stripe);
 result.stripeKeySource=env.STRIPE_SANDBOX_SECRET_KEY?'sandbox_specific':'generic_preview';
 result.stripeCheck='not_attempted';
 if(result.sandboxStripeKey&&receipt){
  try{
   const u=new URL('https://api.stripe.com/v1/checkout/sessions/'+receipt.checkout_session_id);
   u.searchParams.append('expand[]','payment_intent.latest_charge');
   result.stripeCheck='session_http';
   const r=await get(u,{Authorization:'Bearer '+stripe});
   result.stripeHttpStatus=r.status;
   const s=await r.json();
   if(!r.ok){const c=s?.error?.code;result.stripeErrorCategory=['resource_missing','api_key_expired','permission_denied','secret_key_required','account_invalid'].includes(c)?c:'other';}
   else {
    result.stripeCheck='session_validation';
    const p=validatePaidSession(s,false,owner);
    result.stripeCheck='settlement_validation';
    const i=s.payment_intent,c=i?.latest_charge;
    result.settlementChecks={intentExpanded:!!i&&typeof i==='object',intentSucceeded:i?.status==='succeeded',intentSandbox:i?.livemode===false,intentAmount:i?.amount===2000&&i?.amount_received===2000,intentCurrency:i?.currency==='usd',chargeExpanded:!!c&&typeof c==='object',chargeMatchesIntent:c?.payment_intent===i?.id,chargeSandbox:c?.livemode===false,chargeAmount:c?.amount===2000&&c?.currency==='usd',chargePaid:c?.paid===true,chargeCaptured:c?.captured===true,chargeNotRefunded:c?.refunded===false&&c?.amount_refunded===0,chargeNotDisputed:c?.disputed===false};
    verifySettledPaidIntent(s,p,false);
    result.stripeCheck='receipt_binding';
    if(p.intentId!==receipt.payment_intent_id||p.sessionId!==receipt.checkout_session_id||s.metadata.checkout_request_id!==request||s.metadata.purchase_kind!=='new_service')throw Error('stripe_binding');
    result.sandboxSettlementVerified=true;result.stripeCheck='passed';
   }
  }catch{}
 }
 try{loginEncryptionKey(env);result.encryptionKeyAvailable=true;const ctx={environment:'preview',ownerId:randomUUID(),attemptId:randomUUID(),sessionId:'cs_test_FictionalDiagnostic'};const l=generateStreamingLogin();const e=sealStreamingLogin(l,ctx,env);const d=openStreamingLogin(e,ctx,env);result.encryptionRoundTrip=d.username===l.username&&d.password===l.password;}catch{}
 console.log('KS_SERVER_CONFIG_RESULT '+JSON.stringify(result));
 await mkdir('dist',{recursive:true});await writeFile('dist/index.html','<!doctype html><title>Restricted diagnostic</title><p>Diagnostic completed. No customer operations available.</p>');
}catch{console.error('KS_SERVER_CONFIG_BLOCKED');process.exitCode=1;}
