import { createLiveWebhookCandidate } from './ks-live-webhook-candidate.js';
import { getPlan } from './ks-payment-validation.js';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const cols = 'checkout_session_id,user_id,request_id,binding_version,livemode,tier,connections,duration_days,amount_cents,currency,kind,return_origin,created_epoch,expires_epoch,bound_at,renewal_customer_id,renewal_external_id';
// Remains new-service-only unless the separate trusted renewal receipt gate is enabled.
export function createLiveBindingReader(admin, { allowRenewal = false } = {}) {
 return { async load(id) {
  if (!/^cs_live_[A-Za-z0-9]+$/.test(id)) throw Error('invalid_session');
  const {data:r,error} = await admin.from('ks_live_checkout_requests').select(cols).eq('checkout_session_id',id).maybeSingle();
  if(error || !r) return null;
  const renewal=allowRenewal===true && r.binding_version===2 && r.kind==='renewal'
    && uuid(r.renewal_customer_id) && Number.isSafeInteger(r.renewal_external_id) && r.renewal_external_id>0;
  const newService=r.binding_version===1 && r.kind==='new_service' && r.renewal_customer_id===null && r.renewal_external_id===null;
  if(r.checkout_session_id!==id || r.livemode!==true || (!newService && !renewal) || !uuid(r.user_id) || !uuid(r.request_id) || r.currency!=='usd' || r.return_origin!=='https://kristalstream.com' || !Number.isFinite(Date.parse(r.bound_at)) || !Number.isSafeInteger(r.created_epoch) || r.expires_epoch!==r.created_epoch+3600) return null;
  const bound=Date.parse(r.bound_at)/1000;
  if(bound<r.created_epoch || bound>=r.expires_epoch) return null;
  const p=getPlan(r.tier,r.connections);
  if(p.tier!==r.tier || p.connections!==r.connections || p.cents!==r.amount_cents || p.days!==r.duration_days) return null;
  return {sessionId:id,userId:r.user_id,livemode:true,tier:p.tier,connections:p.connections,cents:p.cents,days:p.days,interval:p.interval,...(renewal?{kind:'renewal',customerId:r.renewal_customer_id,externalId:r.renewal_external_id}:{})};
 }};
}
// Raw Node request transport. Not deployed. No credentials read from environment.
export function createPreviewHttpHandler({ enabled=false, stripe, signingSecret, bindings, admin }={}) {
 const core=createLiveWebhookCandidate({enabled,stripe,signingSecret,bindings,admin});
 return async (req,res)=>{
  const reply=(status,code)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({code}));};
  if(enabled!==true) return reply(503,'webhook_locked');
  if(req.method!=='POST') return reply(405,'method_not_allowed');
  if(req.url!=='/api/ks-payment-webhook-preview') return reply(404,'not_found');
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) return reply(415,'unsupported_content_type');
  const signatures=[];
  for(let i=0;i<req.rawHeaders.length;i+=2) if(req.rawHeaders[i].toLowerCase()==='stripe-signature') signatures.push(req.rawHeaders[i+1]);
  if(signatures.length!==1 || signatures[0].length>8192) return reply(400,'invalid_request');
  const limit=1024*1024; let size=0; const chunks=[];
  try {
   for await(const chunk of req){size+=chunk.length;if(size>limit){return reply(413,'payload_too_large');}chunks.push(chunk);}
   const r=await core({method:req.method,rawBody:Buffer.concat(chunks,size),signature:signatures[0]});
   return reply(r.status,r.body.code);
  } catch {if(!res.headersSent)return reply(503,'request_requires_review');}
 };
}

