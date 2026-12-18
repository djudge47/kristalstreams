import {fetch} from 'undici';
import {createFixieDispatcher,fixieProxyUrl} from './ks-fixie-proxy.js';
import {readAccountJson,readLineJson} from './ks-roomba-account-reader.js';
import {normalizeProviderLine} from './ks-roomba-line-snapshot.js';
import {legacyStreamingPassword,legacyStreamingUsername} from '../_shared/ks-existing-link-input.js';

// Dedicated GET-only adapter for existing subscriptions. Uses the same fixed Roomba
// URL and whitelisted proxy as the reviewed trial/read-only integrations.
// Existing-link verification is a separate, least-privilege GET-only capability.
// Paid provisioning may be enabled in the shared process. Never mutate that
// environment or pass its worker credentials to this adapter; derive only the
// read context and explicitly deny provider writes within it.
export function existingLinkReadEnvironment(env) {
  return Object.freeze({
    VERCEL_ENV:env.VERCEL_ENV,
    KS_EXISTING_CUSTOMER_LINK_ENABLED:env.KS_EXISTING_CUSTOMER_LINK_ENABLED,
    KS_LIVE_PROVIDER_READ_ENABLED:env.KS_LIVE_PROVIDER_READ_ENABLED,
    KS_LIVE_PROVIDER_WRITE_ENABLED:['true','false'].includes(env.KS_LIVE_PROVIDER_WRITE_ENABLED)?'false':undefined,
    KS_LIVE_ROOMBA_API_URL:env.KS_LIVE_ROOMBA_API_URL,
    KS_LIVE_ROOMBA_API_KEY:env.KS_LIVE_ROOMBA_API_KEY,
    FIXIE_URL:env.FIXIE_URL
  });
}
export const existingLinkEnabled = env => env.VERCEL_ENV==='production' &&
  env.KS_EXISTING_CUSTOMER_LINK_ENABLED==='true' &&
  env.KS_LIVE_PROVIDER_READ_ENABLED==='true' && env.KS_LIVE_PROVIDER_WRITE_ENABLED==='false';
const endpoint='https://cdn.rooomba.tv/WDXTMHmN/';
const id = v => typeof v==='string' && /^[1-9]\d{0,14}$/.test(v);
const mismatch = () => Object.assign(Error('Existing login could not be verified'),{code:'KS_EXISTING_LOGIN_REJECTED'});
export function createExistingLinkProvider({env=process.env,fetchImpl=fetch,dispatcherFactory=createFixieDispatcher}={}) {
  if(!existingLinkEnabled(env)||env.KS_LIVE_ROOMBA_API_URL!==endpoint||
    typeof env.KS_LIVE_ROOMBA_API_KEY!=='string'||!env.KS_LIVE_ROOMBA_API_KEY||/\s/.test(env.KS_LIVE_ROOMBA_API_KEY))throw Error('Existing verification unavailable');
  const proxy=fixieProxyUrl(env.FIXIE_URL).href;
  async function get(action,lineId,expectedPassword){
    if(!existingLinkEnabled(env)||!['user_info','get_line'].includes(action)||(action==='get_line'&&(!id(lineId)||!legacyStreamingPassword(expectedPassword))))throw Error('Existing verification unavailable');
    const dispatcher=dispatcherFactory(proxy);
    try{
      if(!dispatcher||typeof dispatcher.dispatch!=='function')throw Error('Existing verification unavailable');
      const url=new URL(endpoint);
      url.searchParams.set('api_key',env.KS_LIVE_ROOMBA_API_KEY);
      url.searchParams.set('action',action);
      if(action==='get_line')url.searchParams.set('id',lineId);
      // The customer's streaming password is never placed in a URL or sent
      // to the provider; the password from the authorized line response is
      // compared in memory by the streaming parser and discarded.
      const res=await fetchImpl(url,{method:'GET',redirect:'manual',dispatcher,
        headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
      if(!res.ok){await res.body?.cancel().catch(()=>{});throw Error('Existing verification unavailable');}
      if(action==='get_line')return normalizeProviderLine(await readLineJson(res,{
        expectedLinePassword:expectedPassword,allowLegacyExistingPassword:true}),[env.KS_LIVE_ROOMBA_API_KEY,env.FIXIE_URL]);
      const payload=await readAccountJson(res);
      if(payload?.error||![true,'STATUS_SUCCESS','success'].includes(payload?.status)||
        !id(String(payload?.data?.id)))throw Error('Existing verification unavailable');
      return String(payload.data.id);
    }catch(err){if(err?.code==='KS_LINE_LOGIN_MISMATCH')throw mismatch();throw Error('Existing verification unavailable');}
    finally{if(dispatcher?.close)void Promise.resolve(dispatcher.close()).catch(()=>{});}
  }
  return {async verify(lineId,login){
    if(!id(lineId)||!legacyStreamingUsername(login?.username)||!legacyStreamingPassword(login?.password))throw mismatch();
    const line=await get('get_line',lineId,login.password);
    if(line.id!==lineId||line.username!==login.username)throw mismatch();
    const reseller=await get('user_info');
    if(line.resellerId!==reseller)throw mismatch();
    return {...line,passwordVerified:true};
  }};
}
