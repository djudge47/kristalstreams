import {createRoombaPreviewHandler} from '../../_server/ks-roomba-preview.js';
const exactTrial=packages=>{const matches=Array.isArray(packages)?packages.filter(p=>p.id==='1'):[];const p=matches[0];return matches.length===1&&p?.issues?.length===0&&p.maxConnections===1&&p.trial?.count===36&&p.trial?.unit==='hours'&&p.trial?.credits===0&&Array.isArray(p.bouquets)&&p.bouquets.length>0&&new Set(p.bouquets).size===p.bouquets.length&&p.bouquets.every(Number.isSafeInteger);};
export const trialPreviewEnabled=env=>env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='dev/ks-self-service-trial-candidate-20261216';
// The hosted probe can only invoke existing read-only account and package handlers;
// no create_line, get_line, database client, or email sender is imported here.
export function createTrialProviderPreviewProbe({env=process.env,handlerFactory=createRoombaPreviewHandler}={}){
 return async()=>{
  const empty={mode:'read-only',providerConnected:false,trialPackageVerified:false,providerWrites:0,databaseWrites:0,emailsSent:0};
  if(!trialPreviewEnabled(env)||!env.ROOMBA_PREVIEW_SECRET)return {...empty,state:'locked'};
  const read=async readAction=>{let code,body;await handlerFactory({env,readAction})({method:'GET',headers:{authorization:`Bearer ${env.ROOMBA_PREVIEW_SECRET}`}},{setHeader(){},status(n){code=n;return this;},json(v){body=v;return this;}});return {code,body};};
  try{
   const [a,p]=await Promise.all([read('user_info'),read('packages')]);
   const linked=a.code===200&&a.body?.status==='connected'&&a.body?.mode==='read-only'&&a.body?.transport==='fixie'&&a.body?.databaseWrites===false&&/^[1-9]\d{0,14}$/.test(String(a.body?.account?.id))&&typeof a.body?.account?.username==='string'&&/^[A-Za-z0-9_.-]{3,64}$/.test(a.body.account.username)&&/^\d{1,7}(?:\.\d{1,6})?$/.test(String(a.body?.account?.credits))&&Number(a.body.account.credits)<=1000000;
   const verified=linked&&p.code===200&&p.body?.status==='packages_ready'&&p.body?.mode==='read-only'&&p.body?.transport==='fixie'&&p.body?.databaseWrites===false&&exactTrial(p.body.packages);
   return {...empty,state:verified?'trial_read_verified':linked?'trial_package_unverified':'provider_unavailable',providerConnected:linked,trialPackageVerified:verified,...(verified?{durationHours:36,connections:1,creditCost:0}:{}),emailDeliveryVerified:false};
  }catch{return {...empty,state:'provider_unavailable',emailDeliveryVerified:false};}
 };
}
