import {trialPreviewEnabled} from '../payment-release/_server/ks-trial-provider-preview.js';
import {runTrialPreview,previewScenarios} from '../payment-release/_server/ks-trial-preview-runtime.js';
export function createTrialPreviewHandler({env=process.env,run=runTrialPreview}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  if(!trialPreviewEnabled(env))return res.status(404).json({state:'locked'});
  if(req.method!=='POST')return res.status(405).json({state:'method_denied'});
  if(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length!==1||!previewScenarios.includes(req.body.scenario))return res.status(400).json({state:'invalid_fixture'});
  try{return res.status(200).json(await run(req.body.scenario));}catch{return res.status(503).json({state:'fixture_unavailable'});}
 };
}
export default createTrialPreviewHandler();
