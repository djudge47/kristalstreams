import {createHmac} from 'node:crypto';
const env=process.env,expected='https://jvmaliylbifeboxavrox.supabase.co',account='acct_1RMClEH5y1cguXFG';
const url=(env.VITE_SUPABASE_URL||'').trim().replace(/\/$/,'');
const anon=(env.VITE_SUPABASE_ANON_KEY||'').trim(),service=(env.SUPABASE_SERVICE_ROLE_KEY||'').trim(),key=(env.STRIPE_SECRET_KEY||'').trim();
const result={productionEnvironment:env.VERCEL_ENV==='production',restoredProjectMatches:url===expected,anonymousKeyPresent:!!anon,serviceKeyPresent:!!service,distinctDatabaseKeys:!!anon&&!!service&&anon!==service,stripeLiveKeyFormat:/^(sk|rk)_live_[A-Za-z0-9]+$/.test(key),stripePublishableLiveFormat:/^pk_live_[A-Za-z0-9]+$/.test((env.VITE_STRIPE_PUBLISHABLE_KEY||'').trim()),webhookSecretFormat:/^whsec_[A-Za-z0-9]+$/.test((env.STRIPE_WEBHOOK_SECRET||'').trim()),liveReceiptFlagEnabled:env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED==='true',legacyLivePaymentFlagEnabled:env.KS_LIVE_PAYMENTS_ENABLED==='true',checkoutIntentFlagEnabled:env.KS_CHECKOUT_INTENT_ENABLED==='true',stripeAccountVerified:false,stripeLiveBalanceVerified:false,anonymousPrivateReadDenied:false,serviceBindingReadVerified:false,servicePurchaseIntentReadVerified:false,serviceReceiptReadVerified:false};
const statuses={};
async function read(endpoint,headers,method='GET'){
 try{return await fetch(endpoint,{method,headers,redirect:'error',signal:AbortSignal.timeout(15000)});}catch{return null;}
}
if(result.productionEnvironment&&result.stripeLiveKeyFormat){
 const headers={Authorization:'Bearer '+key};
 const a=await read('https://api.stripe.com/v1/account',headers);
 statuses.stripeAccountHttpStatus=a?.status??null;
 if(a?.ok){const body=await a.json().catch(()=>null);result.stripeAccountVerified=body?.id===account;statuses.stripeAccountResponse=body?.id===account?'expected_account':typeof body?.id==='string'?'different_account':'missing_account_id';}else{statuses.stripeAccountResponse='request_denied_or_unavailable';}
 const b=await read('https://api.stripe.com/v1/balance',headers);
 statuses.stripeBalanceHttpStatus=b?.status??null;
 if(b?.ok){const body=await b.json().catch(()=>null);result.stripeLiveBalanceVerified=body?.livemode===true;}
}
if(result.productionEnvironment&&result.restoredProjectMatches&&result.distinctDatabaseKeys){
 const binding='/rest/v1/ks_live_checkout_requests?select=checkout_session_id,user_id,request_id,livemode,binding_version,kind,tier,connections,duration_days,amount_cents,currency,customer_email,return_origin,created_epoch,expires_epoch,bound_at,renewal_customer_id,renewal_external_id&limit=0';
 const intent='/rest/v1/ks_setup_purchase_intents?select=checkout_session_id,user_id,kind,new_service_attested,source,captured_at&limit=0';
 const receipt='/rest/v1/ks_payment_receipts?select=checkout_session_id,livemode,activated&limit=0';
 const headers=k=>({apikey:k,Authorization:'Bearer '+k});
 const a=await read(expected+binding,headers(anon),'HEAD');
 statuses.anonymousBindingHttpStatus=a?.status??null;
 result.anonymousPrivateReadDenied=[401,403].includes(a?.status);
 for(const [name,path] of [['serviceBindingReadVerified',binding],['servicePurchaseIntentReadVerified',intent],['serviceReceiptReadVerified',receipt]]){
  const r=await read(expected+path,headers(service),'HEAD');statuses[name+'HttpStatus']=r?.status??null;result[name]=r?.ok===true;
 }
}
const passed=Object.entries(result).every(([k,v])=>k.endsWith('FlagEnabled')?!v:v===true);
console.log('KS_PRODUCTION_CREDENTIAL_AUDIT '+JSON.stringify({...result,...statuses,webhookSigningMatchVerified:false,paymentWrites:0,databaseWrites:0,providerWrites:0,passed}));
if(!passed)throw Error('Production credential audit did not pass; do not promote');

console.log('KS_WEBHOOK_PROOF '+createHmac('sha256',env.STRIPE_WEBHOOK_SECRET.trim()).update('KS-webhook-proof-20261205-7b042ac3d96e51f8','utf8').digest('hex'));
