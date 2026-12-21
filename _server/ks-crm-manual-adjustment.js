const project = 'https://jvmaliylbifeboxavrox.supabase.co';
const opts = {auth:{persistSession:false,autoRefreshToken:false}};
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fields = ['package_name','connections_allowed','expiration_at','account_status','monthly_price','renewal_at'];
const exact = (v, names) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === [...names].sort().join(',');
const date = v => v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v) && Number.isFinite(Date.parse(v)));
const clean = v => typeof v === 'string' && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const valid = (v, existing=false) => exact(v, fields) &&
  (existing && v.package_name === null || clean(v.package_name) && v.package_name.length >= 1 && v.package_name.length <= 160) &&
  Number.isInteger(v.connections_allowed) && v.connections_allowed >= 1 && v.connections_allowed <= 32 &&
  date(v.expiration_at) && date(v.renewal_at) &&
  (existing ? clean(v.account_status) && v.account_status.length <= 40 : ['active','expired','suspended'].includes(v.account_status)) &&
  (v.monthly_price === null || typeof v.monthly_price === 'number' && Number.isFinite(v.monthly_price) && v.monthly_price >= 0 && v.monthly_price <= 10000 && Math.abs(v.monthly_price*100-Math.round(v.monthly_price*100))<1e-7);
export function createManualCrmAdjustment({env=process.env,createClient}={}) {
  return async (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    const reply=(code,body)=>res.status(code).json(body);
    if(env.VERCEL_ENV!=='production'||env.KS_CRM_MANUAL_ADJUSTMENT_ENABLED!=='true')return reply(503,{error:'Manual adjustments are not enabled.'});
    if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,{error:'Method not allowed.'});}
    const headers=req.headers||{};
    if(!['https://www.kristalstream.com','https://kristalstream.com'].includes(headers.origin)||new URL(headers.origin).host!==headers.host)return reply(403,{error:'Use the administrator CRM.'});
    const b=req.body;
    if(!exact(req.query,['view'])||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(headers['content-type']||'')||
      !exact(b,['customerId','panelId','expected','proposed','reason','confirmed'])||!uuid(b.customerId)||!Number.isSafeInteger(b.panelId)||b.panelId<1||
      !valid(b.expected,true)||!valid(b.proposed)||!clean(b.reason)||b.reason.length<10||b.reason.length>400||b.confirmed!==true||
      JSON.stringify(b).length>4096)return reply(400,{error:'Review the exact values and enter a reason (10–400 characters).'});
    const token=typeof headers.authorization==='string'&&/^Bearer ([^\s]+)$/i.exec(headers.authorization)?.[1];
    if(!token)return reply(401,{error:'Please sign in.'});
    if(env.VITE_SUPABASE_URL!==project||!env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return reply(503,{error:'CRM connection is unavailable.'});
    try {
      const auth=createClient(project,env.VITE_SUPABASE_ANON_KEY,opts);
      const {data,error}=await auth.auth.getUser(token);
      const user=data?.user;
      if(error||!uuid(user?.id))return reply(401,{error:'Please sign in again.'});
      if(user.is_anonymous||!user.email_confirmed_at||user.email?.trim().toLowerCase()!=='djudge47@gmail.com')return reply(403,{error:'Administrator access required.'});
      const admin=createClient(project,env.SUPABASE_SERVICE_ROLE_KEY,opts);
      const result=await admin.rpc('ks_crm_manual_adjustment',{p_customer:b.customerId,p_panel:b.panelId,p_actor:user.id,p_expected:b.expected,p_proposed:b.proposed,p_reason:b.reason});
      if(result.error||result.data?.customerId!==b.customerId)return reply(409,{error:'Adjustment was rejected or could not be verified. Refresh the record before retrying.'});
      return reply(200,{status:'saved',providerWrites:false,paymentsCreated:false,customerId:b.customerId});
    } catch {return reply(503,{error:'Save outcome could not be verified. Refresh before retrying.'});}
  };
}
