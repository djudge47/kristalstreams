import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import Stripe from 'npm:stripe@22.6.0';
const ORIGIN="https://kristalstreams-8lmsmgaet-djudge47-7683s-projects.vercel.app";
const EMAIL='dejudge67@gmail.com', REQUEST='ba7d3c3c-7d84-4274-a9ce-7ff61bb996ac';
const ENV={url:Deno.env.get('SUPABASE_URL'),anon:Deno.env.get('SUPABASE_ANON_KEY'),service:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),stripe:Deno.env.get('STRIPE_SANDBOX_SECRET_KEY')};
const sessionId=(x:unknown)=>typeof x==='string'&&/^cs_test_[A-Za-z0-9]{1,192}$/.test(x);
const config={auth:{persistSession:false,autoRefreshToken:false}};
async function stripe(path:string){
 if(!ENV.stripe||!/^sk_test_[A-Za-z0-9]+$/.test(ENV.stripe.trim()))throw Error('test_key_required');
 if(!/^(checkout\/sessions\/cs_test_[A-Za-z0-9]{1,192}|payment_intents\/pi_[A-Za-z0-9]{1,192})$/.test(path))throw Error('invalid_lookup');
 const response=await fetch('https://api.stripe.com/v1/'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+ENV.stripe.trim()}});
 if(!response.ok)throw Error('stripe_request_failed');
 const result=await response.json();if(result?.livemode!==false)throw Error('test_mode_required');return result;
}
function validRow(r:any,uid:string){
 return !!r&&r.user_id===uid&&r.request_id===REQUEST&&r.customer_email===EMAIL&&r.return_origin===ORIGIN&&r.livemode===false&&r.binding_version===1&&r.tier==='bronze'&&r.connections===1&&r.duration_days===30&&r.amount_cents===2000&&r.currency==='usd'&&r.kind==='requires_review'&&Number.isSafeInteger(r.created_epoch)&&r.expires_epoch===r.created_epoch+3600&&(r.checkout_session_id===null||sessionId(r.checkout_session_id));
}
function validSession(s:any,r:any,uid:string){
 const m=s?.metadata;
 return sessionId(s?.id)&&s.livemode===false&&s.mode==='payment'&&s.client_reference_id===uid&&s.customer_email===EMAIL&&s.currency==='usd'&&s.amount_total===2000&&s.amount_subtotal===2000&&s.expires_at===r.expires_epoch&&m?.user_id===uid&&m.plan==='bronze'&&m.interval==='monthly'&&m.price==='20'&&m.connections==='1'&&m.duration_days==='30'&&m.checkout_binding_version==='1'&&m.checkout_request_id===REQUEST&&m.purchase_kind==='requires_review';
}

const signingSecret=Deno.env.get('STRIPE_SANDBOX_WEBHOOK_SECRET');
async function boundedBody(req:Request){
 if(!req.body)throw Error('empty_body');
 const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1048576){await reader.cancel();throw Error('oversize');}chunks.push(value);}}finally{reader.releaseLock();}
 const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.byteLength;}
 return new TextDecoder('utf-8',{fatal:true}).decode(raw);
}
Deno.serve(async req=>{
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(req.method!=='POST')return reply(405,{error:'Method not allowed.'});
 const sig=req.headers.get('Stripe-Signature');
 if(!sig||sig.length>4096)return reply(400,{error:'Signature required.'});
 if(ENV.url!=='https://jvmaliylbifeboxavrox.supabase.co'||!ENV.service||!ENV.stripe||!/^sk_test_[A-Za-z0-9]+$/.test(ENV.stripe.trim())||!/^whsec_[A-Za-z0-9]+$/.test(signingSecret||''))return reply(503,{error:'Sandbox webhook not configured.'});
 let event;
 try{
  const sdk=new Stripe(ENV.stripe.trim());
  event=await sdk.webhooks.constructEventAsync(await boundedBody(req),sig,signingSecret!,300,Stripe.createSubtleCryptoProvider());
 }catch{return reply(400,{error:'Invalid webhook signature or body.'});}
 if(event.livemode!==false)return reply(400,{error:'Live events not accepted.'});
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))return reply(200,{received:true,recorded:false});
 const hint=event.data?.object as any;
 if(hint?.metadata?.checkout_request_id!==REQUEST)return reply(200,{received:true,recorded:false});
 if(!sessionId(hint.id)||hint.livemode!==false)return reply(400,{error:'Invalid sandbox event.'});
 if(hint.payment_status!=='paid')return reply(200,{received:true,recorded:false});
 try{
  const admin=createClient(ENV.url,ENV.service,config);
  const {data:r,error}=await admin.from('ks_checkout_requests').select('*').eq('request_id',REQUEST).eq('checkout_session_id',hint.id).maybeSingle();
  if(error||!r||!validRow(r,r.user_id)||r.checkout_session_id!==hint.id)throw Error('unbound_test_session');
  const {data:owner,error:ownerError}=await admin.auth.admin.getUserById(r.user_id);
  if(ownerError||owner.user?.id!==r.user_id||owner.user.email?.toLowerCase()!==EMAIL||!owner.user.email_confirmed_at||owner.user.is_anonymous)throw Error('invalid_owner');
  const {data:intent,error:intentError}=await admin.from('ks_setup_purchase_intents').select('checkout_session_id,user_id,kind,new_service_attested,source,captured_at').eq('checkout_session_id',hint.id).eq('user_id',r.user_id).maybeSingle();
  if(intentError||intent?.checkout_session_id!==hint.id||intent.kind!=='requires_review'||intent.new_service_attested!==false||intent.source!=='authenticated_checkout'||!Number.isFinite(Date.parse(r.bound_at))||Date.parse(intent.captured_at)!==Date.parse(r.bound_at))throw Error('intent_unverified');
  const s=await stripe('checkout/sessions/'+hint.id);
  if(!validSession(s,r,r.user_id)||s.id!==hint.id||s.status!=='complete'||s.payment_status!=='paid'||typeof s.payment_intent!=='string'||!/^pi_[A-Za-z0-9]{1,192}$/.test(s.payment_intent))throw Error('payment_unconfirmed');
  const pi=await stripe('payment_intents/'+s.payment_intent);
  if(pi.id!==s.payment_intent||pi.status!=='succeeded'||pi.amount_received!==2000||pi.currency!=='usd')throw Error('intent_unconfirmed');
  const {data:receipt,error:receiptError}=await admin.rpc('ks_record_paid_checkout',{p_session_id:s.id,p_payment_intent_id:s.payment_intent,p_user_id:r.user_id,p_livemode:false,p_tier:'bronze',p_connections:1,p_duration_days:30,p_amount_cents:2000,p_currency:'usd'});
  if(receiptError||receipt?.ok!==true||receipt.payment_recorded!==true||receipt.receipt_reference!==s.id||receipt.account_id!==r.user_id||receipt.test_mode!==true||receipt.activated!==false||receipt.provider_activated!==false||receipt.order_queued!==true)throw Error('receipt_needs_review');
  console.log('KS_SANDBOX_WEBHOOK: verified receipt; replay='+String(receipt.replayed===true)+'; queueReplay='+String(receipt.queue_replayed===true));
  return reply(200,{received:true,recorded:true,replayed:receipt.replayed===true,activated:false});
 }catch{console.log('KS_SANDBOX_WEBHOOK: verification needs review');return reply(503,{error:'Receipt verification needs review.'});}
});
