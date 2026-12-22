import {createHistoricalPaymentHandler} from './ks-crm-historical-payment.js';
import {createManualCrmAdjustment} from './ks-crm-manual-adjustment.js';
import {randomBytes} from 'node:crypto';
import {createAdminOriginalLoginRecovery} from './ks-admin-original-login-recovery.js';
import {createServiceSyncHandler} from './ks-crm-service-sync.js';
import {createCustomerStatusHandler} from './ks-roomba-customer-status.js';
import {createAdminPaymentHistoryHandler} from './ks-admin-payment-history.js';
// Original CRM status, comparison and service-only batch review/apply.
// Payment history is read-only; no payment creation, renewal execution or provider-write handlers are registered.
export function createRestoredCrmReadRoute({env=process.env,createClient,readFactory,now=Date.now,dispatcherFactory}={}){
 const internalEnv={...env,ROOMBA_PREVIEW_SECRET:randomBytes(32).toString('hex')};
 const settings={env:internalEnv,createClient,readFactory,now,dispatcherFactory,productionReadOnly:true};
 // Scope the existing read-only adapters to a private, write-disabled environment.
 // Never mutate process.env or pass this override to any database-update route.
 const readSettings={...settings,env:Object.freeze({...internalEnv,KS_LIVE_PROVIDER_WRITE_ENABLED:'false'})};
 const status=createCustomerStatusHandler(readSettings);
 const comparison=createCustomerStatusHandler({...readSettings,comparePackage:true});
 const programming=createCustomerStatusHandler({...readSettings,reviewBouquets:true});
 const serviceSync=createServiceSyncHandler(settings);
 const paymentHistory=createAdminPaymentHistoryHandler({env:internalEnv,createClient});
 const historicalPayment=createHistoricalPaymentHandler({env:internalEnv,createClient});
 const manualAdjustment=createManualCrmAdjustment({env:internalEnv,createClient});
 const originalLoginRecovery=createAdminOriginalLoginRecovery({env:internalEnv,createClient,now});
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  // Target-scoped original login recovery is independent of provider availability.
  if(req.query?.view==='historical-payment')return historicalPayment(req,res);
  if(req.query?.view==='manual-adjustment')return manualAdjustment(req,res);
  if(req.query?.view==='original-login-recovery')return originalLoginRecovery(req,res);
  // Payment history depends on admin/database authorization, never the XUI write/read switches.
  if(req.query?.view==='admin-website-payments'&&internalEnv.VERCEL_ENV==='production')return paymentHistory(req,res);
  if(internalEnv.VERCEL_ENV!=='production'||internalEnv.KS_LIVE_PROVIDER_READ_ENABLED!=='true'||!['true','false'].includes(internalEnv.KS_LIVE_PROVIDER_WRITE_ENABLED))return res.status(503).json({error:'XUI status checks are unavailable.'});
  if(req.query?.view==='customer-programming'&&internalEnv.KS_CRM_BOUQUET_READ_ENABLED==='true'){
   if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed.'});}
   if(Object.keys(req.query||{}).some(k=>!['view','customerId'].includes(k)))return res.status(400).json({error:'Choose a saved customer.'});
   return programming(req,res);
  }
  if(req.query?.view==='service-sync'){
   // Preserve the pre-existing database-update gate during automatic provisioning.
   if(internalEnv.KS_LIVE_PROVIDER_WRITE_ENABLED!=='false')return res.status(503).json({error:'Bulk CRM updates are unavailable.'});
   return serviceSync(req,res);
  }
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed.'});}
  const q=req.query||{};
  if(Object.keys(q).some(k=>!['view','customerId'].includes(k))||!['customer-status','customer-comparison'].includes(q.view))return res.status(400).json({error:'Choose a read-only customer status or comparison.'});
  return (q.view==='customer-comparison'?comparison:status)(req,res);
 };
}

