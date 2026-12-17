import {randomUUID,randomBytes} from 'node:crypto';
import {createSelfServiceTrialCandidate,createSelfServiceTrialCredentialReader} from './ks-self-service-trial-candidate.js';
import {createTrialFixtureProvider,createTrialFixtureEmailSender} from './ks-trial-preview-transports.js';
export const previewScenarios=['success','duplicate','provider_timeout','completion_retry','email_pending'];
const reply=v=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
// One self-contained synthetic request. It models a verified account and outbox;
// no hosted DB/Auth connection, live API, persistent customer data or delivery.
export async function runTrialPreview(scenario='success'){
 if(!previewScenarios.includes(scenario))throw Error('invalid_fixture');
 const env={VERCEL_ENV:'preview',KS_SELF_SERVICE_TRIAL_MODE:'fixture'},ownerId=randomUUID(),token='fixture-token',email='trial@example.invalid',confirmedAt=new Date(Date.now()-1000).toISOString();
 const auth={async getUser(t){if(t!==token)throw Error('fixture_auth');return {id:ownerId,email,email_confirmed_at:confirmedAt,is_anonymous:false};}};
 let record=null,providerLine=null,crm=false,outbox=false,creates=0,emails=0,failComplete=scenario==='completion_retry';
 const owned=i=>record&&record.ownerId===i.ownerId&&record.emailHash===i.emailHash;
 const store={async inspect(i){return record?owned(i)?{state:'existing',attempt:structuredClone(record)}:{state:'ineligible'}:{state:'eligible'};},async claim(a){if(record)return false;record={...structuredClone(a),state:'dispatching'};return true;},async checkDispatch(a,i){return owned(i)&&record.attemptId===a&&record.state==='dispatching';},async markVerified(a,i,v){if(!owned(i)||record.attemptId!==a||record.state!=='dispatching')return false;Object.assign(record,v,{state:'provider_verified'});return true;},async markUncertain(a,i){if(owned(i)&&record.attemptId===a&&record.state==='dispatching')record.state='reconciliation_required';},async complete(a,i,v){if(failComplete||!owned(i)||record.attemptId!==a||record.state!=='provider_verified'||record.lineId!==v.lineId||record.expiresAt!==v.expiresAt)return false;record.state='credentials_ready';crm=true;outbox=true;return true;},async readLogin(a,i){return owned(i)&&record.attemptId===a&&record.state==='credentials_ready'&&crm?structuredClone(record):null;}};
 const providerRequest=async(url,options)=>{
  if(url.origin!=='https://trial-provider.example.invalid')throw Error('fixture_endpoint');
  const action=url.searchParams.get('action');
  if(action==='user_info'&&options.method==='GET')return reply({status:'STATUS_SUCCESS',data:{id:'123',username:'fixture',credits:'7.25'}});
  if(action==='packages'&&options.method==='GET')return reply({status:'STATUS_SUCCESS',data:[{id:'1',package_name:'Trial',max_connections:'1',bouquets:'[11,12]',is_trial:1,is_official:0,trial_duration:'36',trial_duration_in:'hours',trial_credits:'0'}]});
  if(action==='create_line'&&options.method==='POST'){
   creates++;const b=options.body;
   if(creates!==1||b.get('trial')!=='1'||b.get('package')!=='1'||b.get('package_duration')!=='36 hours'||b.get('max_connections')!=='1'||JSON.stringify(b.getAll('bouquets_selected[]'))!==JSON.stringify(['11','12']))throw Error('fixture_form');
   providerLine={id:'90001',username:b.get('username'),password:b.get('password'),member_id:'123',package_id:'1',max_connections:1,is_trial:1,enabled:1,admin_enabled:1,bouquet:'[11,12]',exp_date:Math.floor((Date.now()+36*3600000)/1000)};
   if(scenario==='provider_timeout')throw Error('fixture_response_lost');return reply({status:'STATUS_SUCCESS',data:providerLine});
  }
  if(action==='get_line'&&options.method==='GET'&&providerLine&&url.searchParams.get('id')===providerLine.id)return reply({status:'STATUS_SUCCESS',data:providerLine});
  throw Error('fixture_request_denied');
 };
 const provider=createTrialFixtureProvider({env,request:providerRequest});const deps={env,auth,store,provider,emailKey:randomBytes(32),loginKey:randomBytes(32),expectedResellerId:'123'};
 const start=createSelfServiceTrialCandidate(deps);let result=await start({accessToken:token});let initialState=result.state;
 if(scenario==='duplicate'||scenario==='provider_timeout'||scenario==='completion_retry'){failComplete=false;result=await start({accessToken:token});}
 let emailState=outbox?'pending':'not_queued',login=null;
 if(result.state==='credentials_ready'){
  const reader=createSelfServiceTrialCredentialReader(deps);const read=await reader({accessToken:token,attemptId:record.attemptId});if(read.state!=='credentials_ready')throw Error('fixture_login_unavailable');login=read.login;
  const sender=createTrialFixtureEmailSender({env,request:async(url,options)=>{if(url!=='https://trial-email.example.invalid/emails'||options.headers['Idempotency-Key']!=='ks-trial-confirmation/v1/'+record.attemptId)throw Error('fixture_email_format');const p=JSON.parse(options.body);if(p.to[0]!==email||p.text.includes(login.username)||p.text.includes(login.password))throw Error('fixture_secret_email');if(scenario==='email_pending')return new Response('',{status:503});emails++;return reply({id:'fixture-mail-1'});}});
  try{emailState=(await sender({attemptId:record.attemptId,recipient:email,expiresAt:result.expiresAt})).state;}catch{emailState='pending';}
 }
 return {mode:'fixture',state:result.state,initialState,expiresAt:result.expiresAt??null,connections:result.connections??null,crmSimulated:crm,confirmation:emailState,simulatedCreateCalls:creates,simulatedEmailCalls:emails,realProviderWrites:0,realDatabaseWrites:0,realEmailsSent:0,sampleLogin:login};
}
