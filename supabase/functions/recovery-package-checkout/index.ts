import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
// Structural types for the validated database and Stripe response fields.
type CheckoutRequest={user_id:string;request_id:string;customer_email:string;return_origin:string;kind:string;tier:string;connections:number;duration_days:number;amount_cents:number;currency:string;livemode:boolean;binding_version:number;created_epoch:number;expires_epoch:number;checkout_session_id:string|null;bound_at:string};
type CheckoutSession={id:string;livemode:boolean;mode:string;client_reference_id:string;customer_email:string;currency:string;amount_total:number;amount_subtotal:number;expires_at:number;metadata:Record<string,string>;payment_intent:string;payment_status:string;status:string;url:string};
type PurchaseIntent={checkout_session_id:string;user_id:string;kind:string;new_service_attested:boolean;source:string;captured_at:string};
type PaymentCharge={object:string;id:string;livemode:boolean;payment_intent:string;currency:string;amount:number;amount_captured:number;captured:boolean;paid:boolean;status:string;amount_refunded:number;refunded:boolean;disputed:boolean};
type PaymentIntent={latest_charge?:PaymentCharge|null;livemode:boolean;id:string;status:string;amount:number;amount_received:number;currency:string};

// Published Kristal Streams customer prices, in USD cents for the full term.
// Provider credits are deliberately not part of this catalog.
const retailPlans = Object.freeze({
  bronze: Object.freeze({ months: 1, aliases: Object.freeze(['bronze', 'basic']), interval: 'monthly', days: 30, prices: Object.freeze([2000, 3500, 5000, 6500, 8000]) }),
  silver: Object.freeze({ months: 3, aliases: Object.freeze(['silver', 'standard']), interval: '3 months', days: 90, prices: Object.freeze([4500, 7500, 11000, 14000, 17500]) }),
  gold: Object.freeze({ months: 6, aliases: Object.freeze(['gold', 'premium']), interval: '6 months', days: 180, prices: Object.freeze([6000, 10500, 15000, 19500, 24000]) }),
  platinum: Object.freeze({ months: 12, aliases: Object.freeze(['platinum', 'ultimate']), interval: 'yearly', days: 365, prices: Object.freeze([9500, 16500, 23500, 30500, 37500]) }),
});

const ORIGIN="https://kristalstreams-qltnr2e6b-djudge47-7683s-projects.vercel.app", OLD_ORIGIN='https://kristalstreams-8lmsmgaet-djudge47-7683s-projects.vercel.app';
const EMAIL='dejudge67@gmail.com', REQUEST='70df0cca-29b6-4fa6-9bbc-80d5782ffad2', OLD_REQUEST='ba7d3c3c-7d84-4274-a9ce-7ff61bb996ac';

type NewScope={userId:string,email:string,requestId:string,origin:string,startEpoch:number,createUntil:number};
function readNewServiceScope(raw:unknown):NewScope|null{
 if(typeof raw!=='string'||raw.length>1500)return null;
 try{
  const v=JSON.parse(raw),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if(!v||Object.keys(v).sort().join(',')!=='createUntil,email,origin,requestId,startEpoch,userId'
   ||typeof v.userId!=='string'||!uuid.test(v.userId)||typeof v.requestId!=='string'||!uuid.test(v.requestId)||[REQUEST,OLD_REQUEST].includes(v.requestId)
   ||typeof v.email!=='string'||v.email.length>254||v.email!==v.email.toLowerCase()||v.email===EMAIL||!/^\S+@[^\s@]+\.[^\s@]+$/.test(v.email)||v.email.split('@').length!==2
   ||typeof v.origin!=='string'||!/^https:\/\/kristalstreams-[a-z0-9]+-djudge47-7683s-projects\.vercel\.app$/.test(v.origin)||[ORIGIN,OLD_ORIGIN].includes(v.origin)
   ||!Number.isSafeInteger(v.startEpoch)||!Number.isSafeInteger(v.createUntil)||v.startEpoch<=0||v.createUntil<=v.startEpoch||v.createUntil-v.startEpoch>3600)return null;
  return Object.freeze(v);
 }catch{return null;}
}
const NEW_SCOPE=readNewServiceScope(Deno.env.get('KS_SANDBOX_NEW_SERVICE_SCOPE'));
const newRequest=(r:CheckoutRequest,uid:string)=>!!NEW_SCOPE&&r?.request_id===NEW_SCOPE.requestId&&r.user_id===uid&&uid===NEW_SCOPE.userId
 &&r.customer_email===NEW_SCOPE.email&&r.return_origin===NEW_SCOPE.origin&&r.kind==='new_service'
 &&r.tier==='bronze'&&r.connections===1&&r.created_epoch>=NEW_SCOPE.startEpoch&&r.created_epoch<NEW_SCOPE.createUntil;
function settledNewCharge(pi:PaymentIntent,s:CheckoutSession,r:CheckoutRequest){
 const c=pi?.latest_charge;
 return pi?.livemode===false&&pi.id===s.payment_intent&&pi.status==='succeeded'&&pi.amount===r.amount_cents
  &&pi.amount_received===r.amount_cents&&pi.currency==='usd'&&c?.object==='charge'&&/^ch_[A-Za-z0-9]+$/.test(c.id||'')
  &&c.livemode===false&&c.payment_intent===pi.id&&c.currency==='usd'&&c.amount===r.amount_cents&&c.amount_captured===r.amount_cents
  &&c.captured===true&&c.paid===true&&c.status==='succeeded'&&c.amount_refunded===0&&c.refunded===false&&c.disputed===false;
}

const ENV={url:Deno.env.get('SUPABASE_URL'),anon:Deno.env.get('SUPABASE_ANON_KEY'),service:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),stripe:Deno.env.get('STRIPE_SANDBOX_SECRET_KEY')};
const config={auth:{persistSession:false,autoRefreshToken:false}};
const sessionId=(x:unknown):x is string=>typeof x==='string'&&/^cs_test_[A-Za-z0-9]{1,192}$/.test(x);
const intentId=(x:unknown):x is string=>typeof x==='string'&&/^pi_[A-Za-z0-9]{1,192}$/.test(x);
function order(plan:unknown,connections:unknown){
 if(typeof plan!=='string'||!Number.isInteger(connections)||Number(connections)<1||Number(connections)>5)return null;
 const hit=Object.entries(retailPlans).find(([,v])=>v.aliases.includes(plan));if(!hit)return null;
 const [tier,v]=hit;return {tier,connections:Number(connections),days:v.days,cents:v.prices[Number(connections)-1],interval:v.interval};
}
async function stripe(path:string,body?:URLSearchParams,requestId=REQUEST,expandCharge=false){
 if(!ENV.stripe||!/^sk_test_[A-Za-z0-9]+$/.test(ENV.stripe.trim()))throw Error('test_key_required');
 if(body?path!=='checkout/sessions':! /^(balance|checkout\/sessions\/cs_test_[A-Za-z0-9]{1,192}|payment_intents\/pi_[A-Za-z0-9]{1,192})$/.test(path))throw Error('invalid_stripe_path');
 if(body&&requestId!==REQUEST&&requestId!==NEW_SCOPE?.requestId)throw Error('invalid_request_scope');
 if(expandCharge&&(body||!path.startsWith('payment_intents/')))throw Error('invalid_expansion');
 const response=await fetch('https://api.stripe.com/v1/'+path+(expandCharge?'?expand%5B%5D=latest_charge':''),{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+ENV.stripe.trim(),...(body?{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'ks-recovery-package-v1-'+requestId}:{})},body});
 if(!response.ok)throw Error('stripe_request_failed');
 const result=await response.json();if(result?.livemode!==false)throw Error('test_mode_required');return result;
}
function validRow(r:CheckoutRequest,uid:string){
 const o=order(r?.tier,r?.connections);
 return !!o&&r.user_id===uid&&((r.customer_email===EMAIL&&r.kind==='requires_review'&&((r.request_id===REQUEST&&r.return_origin===ORIGIN)||(r.request_id===OLD_REQUEST&&r.return_origin===OLD_ORIGIN&&o.tier==='bronze'&&o.connections===1)))||newRequest(r,uid))&&r.livemode===false&&r.binding_version===1&&r.tier===o.tier&&r.duration_days===o.days&&r.amount_cents===o.cents&&r.currency==='usd'&&Number.isSafeInteger(r.created_epoch)&&r.expires_epoch===r.created_epoch+3600&&(r.checkout_session_id===null||sessionId(r.checkout_session_id));
}
function validSession(s:CheckoutSession,r:CheckoutRequest,uid:string){
 const o=order(r.tier,r.connections),m=s?.metadata;
 return !!o&&validRow(r,uid)&&sessionId(s?.id)&&s.livemode===false&&s.mode==='payment'&&s.client_reference_id===uid&&s.customer_email===r.customer_email&&s.currency==='usd'&&s.amount_total===o.cents&&s.amount_subtotal===o.cents&&s.expires_at===r.expires_epoch&&m?.user_id===uid&&m.plan===o.tier&&m.interval===o.interval&&m.price===String(o.cents/100)&&m.connections===String(o.connections)&&m.duration_days===String(o.days)&&m.checkout_binding_version==='1'&&m.checkout_request_id===r.request_id&&m.purchase_kind===r.kind;
}
function validIntent(i:PurchaseIntent,r:CheckoutRequest){
 return i?.checkout_session_id===r.checkout_session_id&&i.user_id===r.user_id&&i.kind===r.kind&&i.new_service_attested===(r.kind==='new_service')&&i.source==='authenticated_checkout'&&Number.isFinite(Date.parse(r.bound_at))&&Date.parse(i.captured_at)===Date.parse(r.bound_at);
}
async function routeVerifiedSandbox(admin:ReturnType<typeof createClient>,s:CheckoutSession,r:CheckoutRequest,uid:string){
 const {data:route,error:routeError}=await admin.rpc('ks_route_sandbox_receipt',{p_session:s.id,p_owner:uid,p_intent:s.payment_intent});
 if(routeError||route?.ok!==true||route.reference!==s.id||route.account_id!==uid||route.test_mode!==true||route.request_kind!==r.kind||!(r.kind==='requires_review'?route.destination==='manual_review'&&['review_requested','receipt_requires_review'].includes(route.reason):((route.destination==='new_service_review'&&route.reason==='new_service_requested')||(route.destination==='manual_review'&&['existing_service','owner_unconfirmed','receipt_requires_review'].includes(route.reason))))||typeof route.replayed!=='boolean'||typeof route.routed_at!=='string'||!Number.isFinite(Date.parse(route.routed_at)))throw Error('route_needs_review');
 return {review_destination:route.destination,review_reason:route.reason,route_replayed:route.replayed};
}
async function verifyAndRecord(admin:ReturnType<typeof createClient>,r:CheckoutRequest,uid:string){
 if(!validRow(r,uid)||!sessionId(r.checkout_session_id))throw Error('binding_unverified');
 const {data:i,error}=await admin.from('ks_setup_purchase_intents').select('checkout_session_id,user_id,kind,new_service_attested,source,captured_at').eq('checkout_session_id',r.checkout_session_id).eq('user_id',uid).maybeSingle();
 if(error||!validIntent(i,r))throw Error('intent_unverified');
 const s=await stripe('checkout/sessions/'+r.checkout_session_id);
 if(!validSession(s,r,uid)||s.id!==r.checkout_session_id||s.status!=='complete'||s.payment_status!=='paid'||!intentId(s.payment_intent))throw Error('payment_unconfirmed');
 const pi=await stripe('payment_intents/'+s.payment_intent,undefined,REQUEST,r.kind==='new_service');
 if(pi.id!==s.payment_intent||pi.status!=='succeeded'||pi.amount_received!==r.amount_cents||pi.currency!=='usd'||(r.kind==='new_service'&&!settledNewCharge(pi,s,r)))throw Error('payment_intent_unconfirmed');
 const {data:receipt,error:receiptError}=await admin.rpc('ks_record_paid_checkout',{p_session_id:s.id,p_payment_intent_id:s.payment_intent,p_user_id:uid,p_livemode:false,p_tier:r.tier,p_connections:r.connections,p_duration_days:r.duration_days,p_amount_cents:r.amount_cents,p_currency:'usd'});
 if(receiptError||receipt?.ok!==true||receipt.payment_recorded!==true||receipt.receipt_reference!==s.id||receipt.account_id!==uid||receipt.test_mode!==true||receipt.activated!==false||receipt.provider_activated!==false||receipt.order_queued!==true)throw Error('receipt_needs_review');
 const review=await routeVerifiedSandbox(admin,s,r,uid);
 return {ok:true,payment_recorded:true,test_mode:true,activated:false,provider_activated:false,receipt_reference:s.id,order_status:receipt.order_status,replayed:receipt.replayed===true,queue_replayed:receipt.queue_replayed===true,...review};
}

Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const isNewOrigin=!!NEW_SCOPE&&origin===NEW_SCOPE.origin;
 const scope=isNewOrigin?NEW_SCOPE:null;
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin, Authorization',...((origin===ORIGIN||isNewOrigin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(origin!==ORIGIN&&!isNewOrigin)return reply(403,{error:'Recovery Preview only.'});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply(405,{error:'Method not allowed.'});
 const token=/^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization')||'')?.[1];
 if(!token||ENV.url!=='https://jvmaliylbifeboxavrox.supabase.co'||!ENV.anon||!ENV.service)return reply(503,{error:'Recovery unavailable.'});
 try{
 const {data,error}=await createClient(ENV.url,ENV.anon,config).auth.getUser(token);const actor=data?.user;
 if(error||!actor?.email_confirmed_at||actor.is_anonymous||!actor.email)return reply(403,{error:'Confirmed account required.'});
 const raw=await req.text();if(raw.length>512)return reply(400,{error:'Invalid request.'});const b=JSON.parse(raw);
 if(!b||typeof b!=='object'||Array.isArray(b))return reply(400,{error:'Invalid request.'});
 const keys=Object.keys(b).sort().join(',');
 const admin=createClient(ENV.url,ENV.service,config);
 if(scope&&(actor.id!==scope.userId||actor.email.toLowerCase()!==scope.email||actor.is_anonymous!==false))return reply(403,{error:'Approved new-service test account required.'});
 if(b.action==='history'&&keys==='action'){
  const {data:rows,error:readError}=await admin.from('ks_payment_receipts').select('tier,connections,duration_days,amount_cents,currency,recorded_at,livemode').eq('user_id',actor.id).order('recorded_at',{ascending:false}).limit(50);
  if(readError||!Array.isArray(rows))throw Error('history_unavailable');
  return reply(200,{ok:true,accountId:actor.id,receipts:rows.map(({livemode,...r})=>({...r,test_mode:!livemode}))});
 }
 const email=scope?.email??EMAIL,requestId=scope?.requestId??REQUEST,kind=scope?'new_service':'requires_review';
 if(actor.email.toLowerCase()!==email)return reply(403,{error:'Verified test customer required.'});
 const {data:profile,error:profileError}=await admin.from('profiles').select('id,email').eq('id',actor.id).maybeSingle();
 if(profileError||profile?.id!==actor.id||profile.email?.toLowerCase()!==email)throw Error('test_profile_unavailable');
 if(b.action==='verify'&&(keys==='action'||(keys==='action,sessionId'&&sessionId(b.sessionId)))){
  let query=admin.from('ks_checkout_requests').select('*').eq('user_id',actor.id);
  query=b.sessionId?query.eq('checkout_session_id',b.sessionId):query.eq('request_id',requestId);
  const {data:r,error}=await query.maybeSingle();if(error||!r)throw Error('saved_session_unavailable');
  return reply(200,await verifyAndRecord(admin,r,actor.id));
 }
 if(b.action!=='create'||keys!==(scope?'action,connections,interval,plan,price,purchaseKind':'action,connections,interval,plan,price')||(scope&&b.purchaseKind!=='new_service'))return reply(400,{error:'Invalid checkout request.'});
 const o=order(b.plan,b.connections);if(!o||typeof b.price!=='number'||b.price!==o.cents/100||b.interval!==o.interval)return reply(400,{error:'Plan price mismatch.'});
 if(scope){
  const stamp=Math.floor(Date.now()/1000);
  if(o.tier!=='bronze'||o.connections!==1||stamp<scope.startEpoch||stamp>=scope.createUntil)return reply(403,{error:'New-service test scope not available.'});
  const {data:eligibility,error:eligibilityError}=await admin.rpc('ks_assert_preview_new_customer',{p_user_id:actor.id});
  if(eligibilityError||eligibility!==true)return reply(403,{error:'Existing or uncertain service requires review.'});
  const {data:prior,error:priorError}=await admin.from('ks_payment_receipts').select('checkout_session_id').eq('user_id',actor.id).limit(2);
  const {data:saved,error:savedError}=await admin.from('ks_checkout_requests').select('checkout_session_id').eq('user_id',actor.id).eq('request_id',requestId).maybeSingle();
  if(priorError||savedError||!Array.isArray(prior)||prior.some((p:{checkout_session_id:string})=>p.checkout_session_id!==saved?.checkout_session_id))return reply(403,{error:'Fresh test customer required.'});
 }
 const balance=await stripe('balance');if(balance.object!=='balance')throw Error('sandbox_unverified');
 const {data:r,error:reserveError}=await admin.rpc('ks_reserve_checkout_request',{p_user_id:actor.id,p_request_id:requestId,p_tier:o.tier,p_connections:o.connections,p_kind:kind,p_origin:origin,p_email:email});
 if(reserveError||!validRow(r,actor.id)||r.request_id!==requestId||r.kind!==kind||r.tier!==o.tier||r.connections!==o.connections)throw Error('reservation_failed');
 if(r.checkout_session_id){
  const existing=await stripe('checkout/sessions/'+r.checkout_session_id);
  if(!validSession(existing,r,actor.id)||existing.id!==r.checkout_session_id)throw Error('session_mismatch');
  if(existing.status==='complete'&&existing.payment_status==='paid'){await verifyAndRecord(admin,r,actor.id);return reply(200,{ok:true,test_mode:true,reference:existing.id,recorded:true});}
 }
 const now=Math.floor(Date.now()/1000);if(now<r.created_epoch||now>=r.expires_epoch||(!r.checkout_session_id&&now>=r.created_epoch+1200))throw Error('test_request_expired');
 const params=new URLSearchParams({mode:'payment',customer_email:email,client_reference_id:actor.id,'payment_method_types[0]':'card','line_items[0][price_data][currency]':'usd','line_items[0][price_data][product_data][name]':'Kristal Streams '+o.tier+' SANDBOX TEST','line_items[0][price_data][unit_amount]':String(o.cents),'line_items[0][quantity]':'1',expires_at:String(r.expires_epoch),success_url:origin+'/payment-success?session_id={CHECKOUT_SESSION_ID}',cancel_url:origin+'/pricing','metadata[user_id]':actor.id,'metadata[plan]':o.tier,'metadata[interval]':o.interval,'metadata[price]':String(o.cents/100),'metadata[connections]':String(o.connections),'metadata[duration_days]':String(o.days),'metadata[checkout_binding_version]':'1','metadata[checkout_request_id]':requestId,'metadata[purchase_kind]':kind});
 const created=r.checkout_session_id?{id:r.checkout_session_id}:await stripe('checkout/sessions',params,requestId);
 if(!sessionId(created.id))throw Error('invalid_test_session');
 const s=await stripe('checkout/sessions/'+created.id);
 if(!validSession(s,r,actor.id)||s.id!==created.id||s.status!=='open'||s.payment_status!=='unpaid')throw Error('session_requires_review');
 const url=new URL(s.url);if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.port||url.username||url.password)throw Error('invalid_checkout_url');
 const {data:binding,error:bindError}=await admin.rpc('ks_bind_checkout_request',{p_user_id:actor.id,p_request_id:requestId,p_session_id:s.id});
 if(bindError||!validRow(binding?.request,actor.id)||binding.request.request_id!==requestId||binding.request.kind!==kind||binding.request.checkout_session_id!==s.id||!validIntent(binding.intent,binding.request))throw Error('binding_failed');
 return reply(200,{ok:true,test_mode:true,url:url.href,reference:s.id});
 }catch{console.log('KS_PACKAGE_CHECKOUT: operation needs review');return reply(503,{error:'Sandbox operation needs review. Do not pay again.'});}
});
