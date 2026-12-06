import {fetch} from 'undici';
import {createFixieDispatcher,fixieProxyUrl} from '../../_server/ks-fixie-proxy.js';
import {readLineJson} from '../../_server/ks-roomba-account-reader.js';
import {normalizeProviderLine} from '../../_server/ks-roomba-line-snapshot.js';
import {buildPaidCreationForm} from '../../_server/ks-paid-create-form.js';
import {createLiveProviderReadAdapter} from './ks-live-provider-read.js';
import {liveExecutionEnabled} from './ks-live-worker-contract.js';
const endpoint='https://cdn.rooomba.tv/WDXTMHmN/';
// Unregistered internal transport; one create invocation per instance.
// The worker must own the durable database dispatch reservation first.
export function createLiveProviderExecution({env={},fetchImpl=fetch,dispatcherFactory=createFixieDispatcher,now=Date.now}={}){
 if(!liveExecutionEnabled(env)||env.KS_LIVE_ROOMBA_API_URL!==endpoint||!env.KS_LIVE_ROOMBA_API_KEY)throw Error('live_provider_locked');
 const proxy=fixieProxyUrl(env.FIXIE_URL).href;
 // The narrow reader receives only its read-only configuration. It exposes no POST.
 const reads=createLiveProviderReadAdapter({env:{...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'false'},fetchImpl,dispatcherFactory,now});
 let attempted=false;
 return {...reads,async create(r,login){
  if(!liveExecutionEnabled(env)||attempted)throw Error('live_provider_locked');
  const form=buildPaidCreationForm({id:r.packageId,duration:{unit:'months',count:r.packageMonths},maxConnections:r.connections,bouquetIds:r.bouquetIds},login);
  attempted=true;let dispatcher;
  try{
   dispatcher=dispatcherFactory(proxy);
   if(!dispatcher||typeof dispatcher.dispatch!=='function'||!liveExecutionEnabled(env))throw Error('live_provider_locked');
   const url=new URL(endpoint);url.searchParams.set('api_key',env.KS_LIVE_ROOMBA_API_KEY);url.searchParams.set('action','create_line');
   const response=await fetchImpl(url,{method:'POST',redirect:'manual',body:form,dispatcher,headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
   if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('provider_response_uncertain');}
   const line=normalizeProviderLine(await readLineJson(response,{expectedLinePassword:login.password}),[env.KS_LIVE_ROOMBA_API_KEY,env.FIXIE_URL]);
   if(line.username!==login.username)throw Error('provider_response_uncertain');
   return {...line,passwordVerified:true};
  }catch{throw Error('provider_response_uncertain');}
  finally{if(dispatcher?.close)void Promise.resolve(dispatcher.close()).catch(()=>{});}
 }};
}
