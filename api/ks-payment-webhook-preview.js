import Stripe from 'stripe';
import { createLiveBindingReader, createPreviewHttpHandler } from '../_server/ks-preview-payment-adapter.js';
import { createLiveWebhookCandidate } from '../_server/ks-live-webhook-candidate.js';
export const config={api:{bodyParser:false}};
const target='https://jvmaliylbifeboxavrox.supabase.co';
const secret='whsec_KSPreviewFixtureOnlyNotARealSecret';
const path='/api/ks-payment-webhook-preview';
const sid='cs_live_KSPreviewFixture123', uid='11111111-1111-4111-8111-111111111111', rid='22222222-2222-4222-8222-222222222222';
const session={id:sid,object:'checkout.session',livemode:true,mode:'payment',status:'complete',payment_status:'paid',client_reference_id:uid,currency:'usd',amount_total:2000,amount_subtotal:2000,metadata:{user_id:uid,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:'pi_KSPreviewFixture123',status:'succeeded',livemode:true,currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_KSPreviewFixture123',livemode:true,payment_intent:'pi_KSPreviewFixture123',amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
function fixture(){
 const sdk=new Stripe('sk_test_KSPreviewFixtureOnly');
 let attempts=0;
 const epoch=1700000000;
 const row={checkout_session_id:sid,user_id:uid,request_id:rid,binding_version:1,livemode:true,tier:'bronze',connections:1,duration_days:30,amount_cents:2000,currency:'usd',kind:'new_service',return_origin:'https://kristalstream.com',created_epoch:epoch,expires_epoch:epoch+3600,bound_at:new Date(epoch*1000).toISOString(),renewal_customer_id:null,renewal_external_id:null};
 const admin={from(table){if(table!=='ks_live_checkout_requests')throw Error('fixture_only');return {select(){return {eq(col,id){if(col!=='checkout_session_id'||id!==sid)throw Error('fixture_only');return {async maybeSingle(){return {data:row,error:null}}}}}}}},async rpc(name,p){if(name!=='ks_record_paid_checkout'||p.p_session_id!==sid||p.p_user_id!==uid||p.p_payment_intent_id!==session.payment_intent.id||p.p_livemode!==true||p.p_amount_cents!==2000||p.p_connections!==1||p.p_duration_days!==30||p.p_tier!=='bronze'||p.p_currency!=='usd')throw Error('fixture_only');attempts++;return {data:{ok:true,payment_recorded:true,test_mode:false,activated:false,provider_activated:false,order_queued:true,receipt_reference:sid,account_id:uid,order_status:'awaiting_activation'},error:null}}};
 const stripe={webhooks:sdk.webhooks,checkout:{sessions:{async retrieve(id){if(id!==sid)throw Error('fixture_only');return session}}}};
 return {sdk,options:{enabled:true,stripe,signingSecret:secret,bindings:createLiveBindingReader(admin),admin},attempts:()=>attempts};
}
const cols='checkout_session_id,user_id,request_id,binding_version,livemode,tier,connections,duration_days,amount_cents,currency,kind,return_origin,created_epoch,expires_epoch,bound_at,renewal_customer_id,renewal_external_id';
async function probe(key){if(!key)return null;const headers={apikey:key,Accept:'application/json'};if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;return (await fetch(target+'/rest/v1/ks_live_checkout_requests?select='+cols+'&limit=0',{method:'HEAD',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)})).status;}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(process.env.VERCEL_ENV!=='preview')return res.status(404).end();
 if(req.method==='POST')return createPreviewHttpHandler(fixture().options)(req,res);
 if(req.method!=='GET')return res.status(405).end();
 const result={mode:'fixture-only/read-only',liveCheckoutEnabled:false,databaseWrites:0,providerWrites:0,paymentWrites:0,realStripeWebhookVerified:false};
 try{
  const f=fixture(),core=createLiveWebhookCandidate(f.options);
  const payload=JSON.stringify({id:'evt_KSPreviewFixture123',livemode:true,type:'checkout.session.completed',data:{object:{object:'checkout.session',id:sid,livemode:true}}});
  const signature=f.sdk.webhooks.generateTestHeaderString({payload,secret});
  const rawBody=Buffer.from(payload);
  const bad=await core({method:'POST',rawBody,signature:'invalid'});
  result.invalidSignatureRejected=bad.status===400&&f.attempts()===0;
  const good=await core({method:'POST',rawBody,signature});
  result.signedFixtureReceiptVerified=good.status===200&&good.body.code==='receipt_recorded'&&f.attempts()===1;
  const locked=await createLiveWebhookCandidate({...f.options,enabled:false})({method:'POST',rawBody,signature});
  result.disabledHandlerRejected=locked.status===503&&f.attempts()===1;
  result.urlMatchesRestoredProject=(process.env.VITE_SUPABASE_URL||'').trim().replace(/\/$/,'')===target;
  if(result.urlMatchesRestoredProject){const a=await probe((process.env.VITE_SUPABASE_ANON_KEY||'').trim());const s=await probe((process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim());result.anonymousStatus=a;result.serviceStatus=s;result.allBindingFieldsReadable=[200,206].includes(s);result.anonymousReadDenied=[401,403].includes(a);}
  const key=(process.env.STRIPE_SANDBOX_SECRET_KEY||process.env.STRIPE_SECRET_KEY||'').trim();
  result.sandboxStripeRead='not_configured_or_not_test_key';
  if(/^[sr]k_test_[A-Za-z0-9]+$/.test(key)){try{const sandbox=new Stripe(key,{timeout:8000,maxNetworkRetries:0});const balance=await sandbox.balance.retrieve();result.sandboxStripeRead=balance.livemode===false?'verified':'unexpected_environment';}catch{result.sandboxStripeRead='failed';}}
  result.fixtureAndDatabasePassed=result.invalidSignatureRejected&&result.signedFixtureReceiptVerified&&result.disabledHandlerRejected&&result.allBindingFieldsReadable&&result.anonymousReadDenied;
  return res.status(result.fixtureAndDatabasePassed?200:503).json(result);
 }catch{return res.status(503).json({...result,diagnosticFailed:true});}
}