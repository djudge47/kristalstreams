import {buildSetupDraft,normalizePackages} from '../../_shared/ks-roomba-setup.js';
import {readAccountJson,readLineJson,readPackageJson} from '../../_server/ks-roomba-account-reader.js';
import {normalizeProviderLine} from '../../_server/ks-roomba-line-snapshot.js';
const providerEndpoint='https://trial-provider.example.invalid/';
const mailEndpoint='https://trial-email.example.invalid/emails';
const fixtureEnabled=env=>env.VERCEL_ENV==='preview'&&env.KS_SELF_SERVICE_TRIAL_MODE==='fixture';
// Wire-format rehearsal only: fixed .invalid host, no real API key, no default fetch.
// Reuses production parsers and existing Trial form builder. The hosted read-only
// probe is a separate module; live writes require a later, independently gated adapter.
export function createTrialFixtureProvider({env={},request,now=Date.now}={}){
 if(!fixtureEnabled(env)||typeof request!=='function')throw Error('fixture_locked');
 let attempted=false,packages;
 const call=async(action,method='GET',body,lineId)=>{
  if(!fixtureEnabled(env)||!['user_info','packages','create_line','get_line'].includes(action)||((action==='create_line')!==(method==='POST')))throw Error('fixture_locked');
  const url=new URL(providerEndpoint);url.searchParams.set('action',action);url.searchParams.set('api_key','fixture_noncredential');if(lineId)url.searchParams.set('id',lineId);
  const res=await request(url,{method,body,redirect:'manual',headers:{Accept:'application/json'}});
  if(!res.ok)throw Error('fixture_provider_unavailable');return res;
 };
 const account=async()=>{const v=await readAccountJson(await call('user_info'));const a=v?.data;if(v?.status!=='STATUS_SUCCESS'||! /^[1-9]\d{0,14}$/.test(String(a?.id))||! /^\d{1,7}(?:\.\d{1,6})?$/.test(String(a?.credits)))throw Error('fixture_provider_unavailable');return {id:String(a.id),credits:a.credits};};
 const line=async(action,login,body,lineId)=>{const r=normalizeProviderLine(await readLineJson(await call(action,body?'POST':'GET',body,lineId),{expectedLinePassword:login.password}));if(r.username!==login.username||(lineId&&r.id!==lineId))throw Error('fixture_line_mismatch');return {...r,passwordVerified:true};};
 return {account,async snapshot(){const checkedAt=now();const [a,v]=await Promise.all([account(),readPackageJson(await call('packages'))]);if(v?.status!=='STATUS_SUCCESS'||!Array.isArray(v.data))throw Error('fixture_package_invalid');packages=normalizePackages(v.data);return {account:a,packages,checkedAt};},
 async create(r,login){if(attempted||!packages||r.packageId!=='1'||r.hours!==36||r.connections!==1||r.creditCostUnits!=='0')throw Error('fixture_creation_locked');
  const draft=buildSetupDraft({packageId:'1',mode:'trial',username:login.username,password:login.password,connections:1,notes:''},packages);
  if(draft.duration!=='36 hours'||draft.estimatedCredits!==0||JSON.stringify(draft.fields['bouquets_selected[]'].map(Number).sort((a,b)=>a-b))!==JSON.stringify(r.bouquetIds))throw Error('fixture_package_changed');
  const form=new FormData();for(const [name,value] of Object.entries(draft.fields))for(const item of Array.isArray(value)?value:[value])form.append(name,item);attempted=true;return line('create_line',login,form);
 },line(id,login){if(!/^[1-9]\d{0,14}$/.test(id))throw Error('fixture_line_invalid');return line('get_line',login,undefined,id);}};
}
export function createTrialFixtureEmailSender({env={},request}={}){
 if(!fixtureEnabled(env)||typeof request!=='function')throw Error('fixture_locked');
 return async({attemptId,recipient,expiresAt}={})=>{
  if(!fixtureEnabled(env)||! /^[a-f0-9-]{36}$/.test(attemptId||'')||recipient!=='trial@example.invalid'||!Number.isFinite(Date.parse(expiresAt)))throw Error('fixture_email_locked');
  const body={from:'Kristal Streams <noreply@kristalstream.com>',to:[recipient],subject:'Your Kristal Streams trial is ready',text:`Your 36-hour trial is ready. Sign in at https://www.kristalstream.com/dashboard for your streaming login and device setup instructions. Trial expires: ${expiresAt}.`};
  const r=await request(mailEndpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Idempotency-Key':'ks-trial-confirmation/v1/'+attemptId,Authorization:'Bearer fixture_noncredential'},body:JSON.stringify(body)});
  if(!r.ok)throw Error('fixture_email_pending');const data=await r.json();if(!/^fixture-[a-z0-9-]+$/.test(data?.id||''))throw Error('fixture_email_pending');return {state:'simulated_sent'};
 };
}
