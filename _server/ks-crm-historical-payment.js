const project='https://jvmaliylbifeboxavrox.supabase.co';
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const methods=['cash','cash_app','zelle','paypal','venmo','bank_transfer','card_external','other'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='2000-01-01'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const valid=v=>exact(v,['amountCents','paidDate','method'])&&Number.isInteger(v.amountCents)&&v.amountCents>0&&v.amountCents<=1000000&&date(v.paidDate)&&methods.includes(v.method);
export function createHistoricalPaymentHandler({env=process.env,createClient}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const reply=(status,body)=>res.status(status).json(body);
  if(env.VERCEL_ENV!=='production'||env.KS_CRM_HISTORICAL_PAYMENT_ENABLED!=='true')return reply(503,{error:'Historical payments are not enabled.'});
  if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,{error:'Method not allowed.'});}
  const h=req.headers??{},b=req.body;
  if(!['https://www.kristalstream.com','https://kristalstream.com'].includes(h.origin)||new URL(h.origin).host!==h.host)return reply(403,{error:'Use the administrator CRM.'});
  if(!exact(req.query,['view'])||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']||'')||
   !exact(b,['customerId','panelId','operationId','paymentId','expected','proposed','reason','confirmed'])||!uuid(b.customerId)||!uuid(b.operationId)||!Number.isSafeInteger(b.panelId)||b.panelId<1||
   !(b.paymentId===null&&b.expected===null||uuid(b.paymentId)&&valid(b.expected))||!valid(b.proposed)||typeof b.reason!=='string'||b.reason.trim()!==b.reason||b.reason.length<3||b.reason.length>400||/[\x00-\x1f\x7f]/.test(b.reason)||b.confirmed!==true||JSON.stringify(b).length>4096)
    return reply(400,{error:'Review the actual amount, original date, payment method and reason.'});
  const token=typeof h.authorization==='string'&&/^Bearer ([^\s]+)$/i.exec(h.authorization)?.[1];
  if(!token)return reply(401,{error:'Sign in first.'});
  if(env.VITE_SUPABASE_URL!==project||!env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return reply(503,{error:'CRM unavailable.'});
  try{
   const {data,error}=await createClient(project,env.VITE_SUPABASE_ANON_KEY,opts).auth.getUser(token),u=data?.user;
   if(error||!uuid(u?.id))return reply(401,{error:'Sign in again.'});
   if(u.is_anonymous||!u.email_confirmed_at||u.email?.trim().toLowerCase()!=='djudge47@gmail.com')return reply(403,{error:'Administrator access required.'});
   const r=await createClient(project,env.SUPABASE_SERVICE_ROLE_KEY,opts).rpc('ks_crm_historical_payment',{p_customer:b.customerId,p_panel:b.panelId,p_actor:u.id,p_operation:b.operationId,p_payment:b.paymentId,p_expected:b.expected,p_proposed:b.proposed,p_reason:b.reason});
   if(r.error||r.data?.customerId!==b.customerId||r.data?.paymentId!==(b.paymentId??b.operationId)||r.data?.operationId!==b.operationId)return reply(409,{error:'Payment not verified. Check history before retrying; a matching payment may already exist.'});
   return reply(200,{status:'saved',customerId:b.customerId,paymentId:r.data.paymentId,operationId:b.operationId,serviceUpdated:false});
  }catch{return reply(503,{error:'Save outcome unknown. Check history before retrying.'});}
 };
}
