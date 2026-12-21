import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
// Structural types for the validated database and Stripe response fields.
type CheckoutRequest={user_id:string;request_id:string;customer_email:string;return_origin:string;kind:string;tier:string;connections:number;duration_days:number;amount_cents:number;currency:string;livemode:boolean;binding_version:number;created_epoch:number;expires_epoch:number;checkout_session_id:string|null;bound_at:string};
type CheckoutSession={id:string;livemode:boolean;mode:string;client_reference_id:string;customer_email:string;currency:string;amount_total:number;amount_subtotal:number;expires_at:number;metadata:Record<string,string>;payment_intent:string;payment_status:string;status:string;url:string};

const ORIGIN="https://kristalstreams-8lmsmgaet-djudge47-7683s-projects.vercel.app";
const EMAIL='dejudge67@gmail.com', REQUEST='ba7d3c3c-7d84-4274-a9ce-7ff61bb996ac';
const ENV={url:Deno.env.get('SUPABASE_URL'),anon:Deno.env.get('SUPABASE_ANON_KEY'),service:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),stripe:Deno.env.get('STRIPE_SANDBOX_SECRET_KEY')};
const sessionId=(x:unknown)=>typeof x==='string'&&/^cs_test_[A-Za-z0-9]{1,192}$/.test(x);
const config={auth:{persistSession:false,autoRefreshToken:false}};
async function stripe(path:string,body?:URLSearchParams){
 if(!ENV.stripe||!/^sk_test_[A-Za-z0-9]+$/.test(ENV.stripe.trim()))throw Error('test_key_required');
 const response=await fetch('https://api.stripe.com/v1/'+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+ENV.stripe.trim(),...(body?{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'ks-recovery-bronze-v1-'+REQUEST}:{})},body});
 if(!response.ok)throw Error('stripe_request_failed');
 const result=await response.json();
 if(result?.livemode!==false)throw Error('test_mode_required');
 return result;
}
function validRow(r:CheckoutRequest,uid:string){
 return !!r&&r.user_id===uid&&r.request_id===REQUEST&&r.customer_email===EMAIL&&r.return_origin===ORIGIN&&r.livemode===false&&r.binding_version===1&&r.tier==='bronze'&&r.connections===1&&r.duration_days===30&&r.amount_cents===2000&&r.currency==='usd'&&r.kind==='requires_review'&&Number.isSafeInteger(r.created_epoch)&&r.expires_epoch===r.created_epoch+3600&&(r.checkout_session_id===null||sessionId(r.checkout_session_id));
}
function validSession(s:CheckoutSession,r:CheckoutRequest,uid:string){
 const m=s?.metadata;
 return sessionId(s?.id)&&s.livemode===false&&s.mode==='payment'&&s.client_reference_id===uid&&s.customer_email===EMAIL&&s.currency==='usd'&&s.amount_total===2000&&s.amount_subtotal===2000&&s.expires_at===r.expires_epoch&&m?.user_id===uid&&m.plan==='bronze'&&m.interval==='monthly'&&m.price==='20'&&m.connections==='1'&&m.duration_days==='30'&&m.checkout_binding_version==='1'&&m.checkout_request_id===REQUEST&&m.purchase_kind==='requires_review';
}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin, Authorization',...(origin===ORIGIN?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(origin!==ORIGIN)return reply(403,{error:'Recovery Preview only.'});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply(405,{error:'Method not allowed.'});
 const token=/^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization')||'')?.[1];
 if(!token||ENV.url!=='https://jvmaliylbifeboxavrox.supabase.co'||!ENV.anon||!ENV.service||!ENV.stripe)return reply(503,{error:'Sandbox configuration unavailable.'});
 try{
 const {data,error}=await createClient(ENV.url,ENV.anon,config).auth.getUser(token);
 const actor=data?.user;
 if(error||!actor?.email_confirmed_at||actor.is_anonymous||actor.email?.toLowerCase()!==EMAIL)return reply(403,{error:'Verified test customer required.'});
 const raw=await req.text();if(raw.length>512)return reply(400,{error:'Invalid request.'});
 const b=JSON.parse(raw);
 if(!b||!['check','create','verify'].includes(b.action)||Object.keys(b).sort().join(',')!==(b.action==='verify'?'action,sessionId':'action')||(b.action==='verify'&&!sessionId(b.sessionId)))return reply(400,{error:'Invalid request.'});
 const admin=createClient(ENV.url,ENV.service,config);
 const balance=await stripe('balance');if(balance.object!=='balance')throw Error('sandbox_unverified');
 const {data:profile,error:profileError}=await admin.from('profiles').select('id,email').eq('id',actor.id).maybeSingle();
 if(profileError||profile?.id!==actor.id||profile.email?.toLowerCase()!==EMAIL)throw Error('test_profile_unavailable');
 const {data:existing,error:readError}=await admin.from('ks_checkout_requests').select('*').eq('user_id',actor.id).eq('request_id',REQUEST).maybeSingle();
 if(readError)throw Error('database_unavailable');
 if(b.action==='check')return reply(200,{ok:true,test_mode:true,database_verified:true});
 if(b.action==='create'){
 const {data:r,error:reserveError}=await admin.rpc('ks_reserve_checkout_request',{p_user_id:actor.id,p_request_id:REQUEST,p_tier:'bronze',p_connections:1,p_kind:'requires_review',p_origin:ORIGIN,p_email:EMAIL});
 if(reserveError||!validRow(r,actor.id))throw Error('reservation_failed');
 const now=Math.floor(Date.now()/1000);if(now<r.created_epoch||now>=r.expires_epoch||(!r.checkout_session_id&&now>=r.created_epoch+1200))throw Error('test_request_expired');
 const params=new URLSearchParams({mode:'payment',customer_email:EMAIL,client_reference_id:actor.id,'payment_method_types[0]':'card','line_items[0][price_data][currency]':'usd','line_items[0][price_data][product_data][name]':'Kristal Streams Bronze SANDBOX TEST','line_items[0][price_data][unit_amount]':'2000','line_items[0][quantity]':'1',expires_at:String(r.expires_epoch),success_url:ORIGIN+'/recovery-checkout?session_id={CHECKOUT_SESSION_ID}',cancel_url:ORIGIN+'/recovery-checkout','metadata[user_id]':actor.id,'metadata[plan]':'bronze','metadata[interval]':'monthly','metadata[price]':'20','metadata[connections]':'1','metadata[duration_days]':'30','metadata[checkout_binding_version]':'1','metadata[checkout_request_id]':REQUEST,'metadata[purchase_kind]':'requires_review'});
 const created=r.checkout_session_id?{id:r.checkout_session_id}:await stripe('checkout/sessions',params);
 if(!sessionId(created.id))throw Error('invalid_test_session');
 const s=await stripe('checkout/sessions/'+created.id);
 if(!validSession(s,r,actor.id)||s.status!=='open'||s.payment_status!=='unpaid')throw Error('session_requires_review');
 const url=new URL(s.url);if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.port||url.username||url.password)throw Error('invalid_checkout_url');
 const {data:binding,error:bindError}=await admin.rpc('ks_bind_checkout_request',{p_user_id:actor.id,p_request_id:REQUEST,p_session_id:s.id});
 if(bindError||!validRow(binding?.request,actor.id)||binding.request.checkout_session_id!==s.id||binding.intent?.user_id!==actor.id||binding.intent?.checkout_session_id!==s.id||binding.intent?.source!=='authenticated_checkout'||binding.intent?.kind!=='requires_review'||binding.intent?.new_service_attested!==false||Date.parse(binding.intent?.captured_at)!==Date.parse(binding.request.bound_at))throw Error('binding_failed');
 return reply(200,{ok:true,url:url.href,reference:s.id});
 }
 if(!validRow(existing,actor.id)||existing.checkout_session_id!==b.sessionId)throw Error('unbound_test_session');
 const {data:intent,error:intentError}=await admin.from('ks_setup_purchase_intents').select('checkout_session_id,user_id,kind,new_service_attested,source,captured_at').eq('checkout_session_id',b.sessionId).eq('user_id',actor.id).maybeSingle();
 if(intentError||intent?.checkout_session_id!==b.sessionId||intent.kind!=='requires_review'||intent.new_service_attested!==false||intent.source!=='authenticated_checkout'||Date.parse(intent.captured_at)!==Date.parse(existing.bound_at))throw Error('intent_unverified');
 const s=await stripe('checkout/sessions/'+b.sessionId);
 if(!validSession(s,existing,actor.id)||s.id!==b.sessionId||s.status!=='complete'||s.payment_status!=='paid'||typeof s.payment_intent!=='string'||!/^pi_[A-Za-z0-9]+$/.test(s.payment_intent))throw Error('payment_unconfirmed');
 const pi=await stripe('payment_intents/'+s.payment_intent);
 if(pi.id!==s.payment_intent||pi.status!=='succeeded'||pi.amount_received!==2000||pi.currency!=='usd')throw Error('payment_intent_unconfirmed');
 const {data:r,error:receiptError}=await admin.rpc('ks_record_paid_checkout',{p_session_id:s.id,p_payment_intent_id:s.payment_intent,p_user_id:actor.id,p_livemode:false,p_tier:'bronze',p_connections:1,p_duration_days:30,p_amount_cents:2000,p_currency:'usd'});
 if(receiptError||r?.ok!==true||r.payment_recorded!==true||r.receipt_reference!==s.id||r.account_id!==actor.id||r.test_mode!==true||r.activated!==false||r.provider_activated!==false||r.order_queued!==true)throw Error('receipt_needs_review');
 return reply(200,{ok:true,payment_recorded:true,test_mode:true,activated:false,provider_activated:false,receipt_reference:s.id});
 }catch{console.log('KS_SANDBOX_CHECKOUT: request not confirmed');return reply(503,{error:'Sandbox operation needs review. Do not pay again.'});}
});
