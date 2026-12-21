const target='https://jvmaliylbifeboxavrox.supabase.co';
const options={auth:{persistSession:false,autoRefreshToken:false}};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const columns='user_id,livemode,tier,connections,duration_days,amount_cents,currency,recorded_at';
export function createWebsiteReceiptReader({createClient,env=process.env}={}){
 return async function receiptHistory(req,res){
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Authorization');
  const fail=(status,error)=>res.status(status).json({error});
  if(req.method!=='GET'){res.setHeader('Allow','GET');return fail(405,'Method not allowed.');}
  if(Object.keys(req.query||{}).length!==1||req.query.view!=='receipt-history')return fail(400,'Invalid history request.');
  const live=env.VERCEL_ENV==='production';
  if(!live&&env.VERCEL_ENV!=='preview')return fail(404,'Receipt history unavailable.');
  const token=typeof req.headers?.authorization==='string'&&/^Bearer ([^\s]+)$/i.exec(req.headers.authorization)?.[1];
  if(!token)return fail(401,'Sign in to view your payment receipts.');
  if(env.VITE_SUPABASE_URL!==target||!env.VITE_SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return fail(503,'Receipt history unavailable.');
  try{
   const auth=createClient(target,env.VITE_SUPABASE_ANON_KEY,options);
   const {data,error}=await auth.auth.getUser(token),user=data?.user;
   if(error||!uuid(user?.id))return fail(401,'Sign in again to view your payment receipts.');
   if(user.is_anonymous||!user.email_confirmed_at)return fail(403,'Confirm your website account first.');
   const admin=createClient(target,env.SUPABASE_SERVICE_ROLE_KEY,options);
   const {data:rows,error:readError}=await admin.from('ks_payment_receipts').select(columns)
    .eq('user_id',user.id).eq('livemode',live).order('recorded_at',{ascending:false}).order('checkout_session_id',{ascending:false}).limit(51);
   if(readError||!Array.isArray(rows)||rows.length>51)throw Error('invalid_receipts');
   const receipts=rows.map(r=>{
    if(r?.user_id!==user.id||r.livemode!==live||!['bronze','silver','gold','platinum'].includes(r.tier)
     ||!Number.isInteger(r.connections)||r.connections<1||r.connections>5||!Number.isInteger(r.duration_days)||r.duration_days<=0
     ||!Number.isSafeInteger(r.amount_cents)||r.amount_cents<=0||r.currency!=='usd'||typeof r.recorded_at!=='string'||!Number.isFinite(Date.parse(r.recorded_at)))throw Error('invalid_receipt');
    return {tier:r.tier,connections:r.connections,duration_days:r.duration_days,amount_cents:r.amount_cents,currency:r.currency,recorded_at:r.recorded_at,test_mode:!live};
   });
   return res.status(200).json({accountId:user.id,receipts:receipts.slice(0,50),hasMore:receipts.length>50});
  }catch{return fail(503,'Payment records could not be checked. Do not pay again if you already paid.');}
 };
}
