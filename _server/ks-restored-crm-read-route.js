import {randomBytes} from 'node:crypto';
import {createCustomerStatusHandler} from './ks-roomba-customer-status.js';
// Restore the original GET status and comparison only. No saved trial,
// renewal, payment, sync-apply or provider-write handlers are registered.
export function createRestoredCrmReadRoute({env=process.env,createClient,readFactory,now=Date.now,dispatcherFactory}={}){
 const internalEnv={...env,ROOMBA_PREVIEW_SECRET:randomBytes(32).toString('hex')};
 const settings={env:internalEnv,createClient,readFactory,now,dispatcherFactory,productionReadOnly:true};
 const status=createCustomerStatusHandler(settings);
 const comparison=createCustomerStatusHandler({...settings,comparePackage:true});
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(internalEnv.VERCEL_ENV!=='production'||internalEnv.KS_LIVE_PROVIDER_READ_ENABLED!=='true'||internalEnv.KS_LIVE_PROVIDER_WRITE_ENABLED!=='false')return res.status(503).json({error:'XUI status checks are unavailable.'});
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed.'});}
  const q=req.query||{};
  if(Object.keys(q).some(k=>!['view','customerId'].includes(k))||!['customer-status','customer-comparison'].includes(q.view))return res.status(400).json({error:'Choose a read-only customer status or comparison.'});
  return (q.view==='customer-comparison'?comparison:status)(req,res);
 };
}
