import {createTrialProviderPreviewProbe,trialPreviewEnabled} from '../payment-release/_server/ks-trial-provider-preview.js';
export function createTrialPreviewReadinessHandler({env=process.env,probe=createTrialProviderPreviewProbe({env})}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  if(!trialPreviewEnabled(env))return res.status(404).json({state:'locked'});
  if(req.method!=='GET')return res.status(405).json({state:'method_denied'});
  const result=await probe();return res.status(200).json(result);
 };
}
export default createTrialPreviewReadinessHandler();
