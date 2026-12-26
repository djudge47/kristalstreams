import {createHash,timingSafeEqual} from 'node:crypto';
import {automaticProductionEnabled} from '../payment-release/_server/ks-live-worker-contract.js';
import {createProductionAutomaticRuntime} from '../payment-release/_server/ks-auto-production-runtime.js';
const hash=s=>createHash('sha256').update(s).digest();
const states=new Set(['locked','configuration_locked','no_order','completed','requires_review','notification_pending','completion_pending']);
export function createAutoOrderHandler({env=process.env,run=createProductionAutomaticRuntime({env})}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  const reply=(n,v)=>res.status(n).json(v);
  if(env.KS_AUTO_SCHEDULE_ENABLED!=='true'||!automaticProductionEnabled(env))return reply(503,{state:'locked'});
  if(req.method!=='GET')return reply(405,{state:'method_denied'});
  const secret=env.CRON_SECRET,auth=req.headers?.authorization;
  if(typeof secret!=='string'||secret.length<16||secret.length>1024||/\s/.test(secret)||typeof auth!=='string'||auth.length>1031||!timingSafeEqual(hash(auth),hash('Bearer '+secret)))return reply(401,{state:'denied'});
  try{const result=await run();const state=states.has(result?.state)?result.state:'requires_review';
   return reply(['no_order','completed','notification_pending','completion_pending'].includes(state)?200:503,{state});
  }catch{return reply(503,{state:'requires_review'});}
 };
}
export default createAutoOrderHandler();
