// Shared HTTP boundary with distinct fixture and gated production factories.
import {paidChoiceAdmissionEnabled} from './ks-paid-choice-production-gates.js';
import {createPaidChoiceCheckoutRehearsal,createProductionPaidChoiceCheckout} from './ks-paid-choice-checkout-rehearsal.js';
import {checkoutAdmissionEnabled} from './ks-checkout-candidate.js';
import {publicCheckoutEnabled} from './ks-public-checkout-admission.js';
import {ExpiredUnpaidCheckout} from './ks-public-checkout-recovery.js';
function routeCore(deps={},production=false){
 const env=deps.env||{},checkout=(production?createProductionPaidChoiceCheckout:createPaidChoiceCheckoutRehearsal)(deps);
 return async(req,res)=>{
  for(const [k,v] of Object.entries({'Cache-Control':'private, no-store, max-age=0','Vary':'Authorization','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}))res.setHeader(k,v);
  const reply=(status,code)=>res.status(status).json({code});
  if(!(production?paidChoiceAdmissionEnabled(env):env.KS_PAID_CHOICE_REHEARSAL==='fixture-only'&&env.KS_PAID_CHOICE_ENABLED!=='true')||env.KS_LIVE_CHECKOUT_ROUTE_ENABLED!=='true'||!checkoutAdmissionEnabled(env)||!publicCheckoutEnabled(env))return reply(503,'checkout_locked');
  if(req.method!=='POST')return reply(405,'method_not_allowed');
  if(!['https://kristalstream.com','https://www.kristalstream.com'].includes(req.headers?.origin))return reply(403,'origin_denied');
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']||''))return reply(415,'unsupported_content_type');
  if(typeof req.headers?.authorization!=='string'||req.headers.authorization.length>8192||!/^Bearer [^\s]+$/.test(req.headers.authorization))return reply(401,'sign_in_required');
  try{
   const result=await checkout(req);
   if(typeof result?.reference!=='string'||typeof result?.url!=='string')throw Error('checkout_result');
   return res.status(200).json({reference:result.reference,url:result.url});
  }catch(e){
   if(e instanceof ExpiredUnpaidCheckout)return res.status(409).json({code:'checkout_expired_unpaid',requestId:e.requestId,reference:e.reference});
   const code=[400,401,403,405,409].includes(e?.status)?e.status:503;
   return reply(code,code===400?'invalid_checkout':code===401?'sign_in_required':code===403?'checkout_denied':'checkout_requires_review');
  }
 };
}

export function createPaidChoiceCheckoutRouteRehearsal(deps={}){return routeCore(deps,false);}
export function createProductionPaidChoiceCheckoutRoute(deps={}){return routeCore(deps,true);}
