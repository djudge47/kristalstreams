import {fetch,FormData} from 'undici';
import {createFixieDispatcher,fixieProxyUrl} from '../../_server/ks-fixie-proxy.js';
import {readLineJson} from '../../_server/ks-roomba-account-reader.js';
import {normalizeProviderLine} from '../../_server/ks-roomba-line-snapshot.js';
import {buildSetupDraft} from '../../_shared/ks-roomba-setup.js';
import {createLiveProviderReadAdapter} from './ks-live-provider-read.js';
import {trialPilotEnabled,publicTrialActivationEnabled} from './ks-self-service-trial-candidate.js';
import {validStreamingLogin} from '../../_shared/ks-streaming-credential-choice.js';
const endpoint='https://cdn.rooomba.tv/WDXTMHmN/';
export function createTrialLiveProvider(options={}){return createProvider(options,trialPilotEnabled,false);}
export function createPublicTrialLiveProvider(options={}){return createProvider(options,publicTrialActivationEnabled,true);}
function createProvider({env={},fetchImpl=fetch,dispatcherFactory=createFixieDispatcher,readFactory=createLiveProviderReadAdapter,now=Date.now}={},enabled,allowCustom){
 if(!enabled(env)||env.KS_TRIAL_PROVIDER_WRITE_ENABLED!=='true'||env.KS_LIVE_ROOMBA_API_URL!==endpoint||!env.KS_LIVE_ROOMBA_API_KEY||/\s/.test(env.KS_LIVE_ROOMBA_API_KEY))throw Error('trial_provider_locked');
 const proxy=fixieProxyUrl(env.FIXIE_URL).href;
 const reads=readFactory({env:{...env,KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'false'},fetchImpl,dispatcherFactory,now,allowCustomTrialLogin:allowCustom});
 let packages,attempted=false;
 return {async snapshot(){const s=await reads.snapshot();packages=s.packages;return s;},account:()=>reads.account(),line:(id,login)=>reads.line(id,login),
 async create(r,login){
  if(!enabled(env)||env.KS_TRIAL_PROVIDER_WRITE_ENABLED!=='true'||attempted||!packages||r.packageId!=='1'||r.hours!==36||r.connections!==1||r.creditCostUnits!=='0'||!validStreamingLogin(login,{allowCustom}))throw Error('trial_provider_locked');
  const draft=buildSetupDraft({packageId:'1',mode:'trial',username:login.username,password:login.password,connections:1,notes:''},packages);
  if(draft.duration!=='36 hours'||draft.estimatedCredits!==0||draft.fields.trial!=='1'||draft.fields.max_connections!=='1'||JSON.stringify(draft.fields['bouquets_selected[]'].map(Number).sort((a,b)=>a-b))!==JSON.stringify(r.bouquetIds))throw Error('trial_package_changed');
  const form=new FormData();for(const [name,value] of Object.entries(draft.fields))for(const item of Array.isArray(value)?value:[value])form.append(name,item);
  attempted=true;let dispatcher;
  try{
   dispatcher=dispatcherFactory(proxy);
   if(!dispatcher||typeof dispatcher.dispatch!=='function'||!enabled(env)||env.KS_TRIAL_PROVIDER_WRITE_ENABLED!=='true')throw Error();
   const url=new URL(endpoint);url.searchParams.set('api_key',env.KS_LIVE_ROOMBA_API_KEY);url.searchParams.set('action','create_line');
   const response=await fetchImpl(url,{method:'POST',redirect:'manual',body:form,dispatcher,headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
   if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error();}
   const line=normalizeProviderLine(await readLineJson(response,{expectedLinePassword:login.password,allowCustomTrialPassword:allowCustom}),[env.KS_LIVE_ROOMBA_API_KEY,env.FIXIE_URL]);
   if(line.username!==login.username)throw Error();
   return {...line,passwordVerified:true};
  }catch{throw Error('trial_provider_response_uncertain');}
  finally{if(dispatcher?.close)void Promise.resolve(dispatcher.close()).catch(()=>{});}
 }};
}

