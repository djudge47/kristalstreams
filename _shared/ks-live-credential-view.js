// Browser-only controller. No credentials are persisted, logged or put in a URL.
import {livePilotUiEnabled,publicCatalogUiEnabled} from './ks-pilot-ui.js';
export const liveCredentialDashboardEnabled=livePilotUiEnabled||publicCatalogUiEnabled;
const validRef=v=>typeof v==='string'&&v.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(v);
const validOwner=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===keys;
export function parseLiveCredentialResponse(raw,accountId,reference,reveal,now=Date.now()){
 if(!validOwner(accountId)||!validRef(reference)||!exact(raw,reveal?'accountId,expiresAt,login,ready,reference':'accountId,expiresAt,ready,reference')||raw.accountId!==accountId||raw.reference!==reference||raw.ready!==true||typeof raw.expiresAt!=='string'||!Number.isFinite(Date.parse(raw.expiresAt))||Date.parse(raw.expiresAt)<=now)throw Error('invalid_response');
 const safe={expiresAt:raw.expiresAt};
 if(!reveal)return safe;
 if(!exact(raw.login,'password,username')||typeof raw.login.username!=='string'||!/^[A-Za-z0-9_.-]{8,64}$/.test(raw.login.username)||typeof raw.login.password!=='string'||!/^[A-Za-z0-9_-]{24,64}$/.test(raw.login.password))throw Error('invalid_login');
 return {...safe,login:{username:raw.login.username,password:raw.login.password}};
}
export function createLiveCredentialView({accountId,reference,getSession,fetcher,publish,visible=()=>true,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
 let active=true,request=null,timer=null,state={kind:'idle'};
 const emit=s=>{state=s;if(active)publish(s);};
 const cancel=()=>{if(request){request.abort();request=null;}if(timer!==null){clearTimer(timer);timer=null;}};
 function hide(){cancel();if(active)emit(state.expiresAt&&Date.parse(state.expiresAt)>now()?{kind:'ready',expiresAt:state.expiresAt}:{kind:'idle'});}
 function invalidate(){cancel();emit({kind:'signed_out'});active=false;}
 function dispose(){cancel();active=false;state={kind:'idle'};}
 async function load(reveal){
  if(!active||request||!visible()||!validOwner(accountId)||!validRef(reference)||reveal&&(state.kind!=='ready'||Date.parse(state.expiresAt)<=now()))return;
  const controller=new AbortController();request=controller;
  const current=()=>active&&request===controller&&!controller.signal.aborted&&visible();
  const deadline=setTimer(()=>{if(request===controller){controller.abort();request=null;emit({kind:'error'});}},20000);
  emit({kind:reveal?'revealing':'checking'});
  try{
   const session=await getSession();
   if(!current())return;
   if(session?.accountId!==accountId||typeof session.token!=='string'||!session.token){invalidate();return;}
   const response=await fetcher(reveal?'/api/ks-live-streaming-login':'/api/ks-live-streaming-login?sessionId='+encodeURIComponent(reference),{method:reveal?'POST':'GET',cache:'no-store',redirect:'error',credentials:'same-origin',signal:controller.signal,headers:{Authorization:'Bearer '+session.token,Accept:'application/json',...(reveal?{'Content-Type':'application/json'}:{})},...(reveal?{body:JSON.stringify({sessionId:reference})}:{})});
   if(!current())return;
   if(response.status===401){invalidate();return;}
   if(response.status===404){emit({kind:'unavailable'});return;}
   if(!response.ok)throw Error('unavailable');
   const raw=await response.json();if(!current())return;
   const result=parseLiveCredentialResponse(raw,accountId,reference,reveal,now());
   const latest=await getSession();if(!current())return;
   if(latest?.accountId!==accountId||latest.token!==session.token){invalidate();return;}
   if(Date.parse(result.expiresAt)<=now())throw Error('expired');
   emit({kind:reveal?'revealed':'ready',...result});
   if(reveal)timer=setTimer(hide,Math.min(60000,Date.parse(result.expiresAt)-now()));
  }catch{if(current())emit({kind:'error'});}
  finally{clearTimer(deadline);if(request===controller)request=null;}
 }
 return {check:()=>load(false),reveal:()=>load(true),hide,invalidate,dispose};
}
