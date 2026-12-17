import {trialPilotEnabled,publicTrialRuntimeEnabled,publicTrialActivationEnabled} from './ks-self-service-trial-candidate.js';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const issuer='https://jvmaliylbifeboxavrox.supabase.co/auth/v1',role='ks_trial_execution_worker';
export async function verifyTrialSession(options){return verifySession(options,false);}
export async function verifyPublicTrialSession(options){return verifySession(options,true);}
async function verifySession({env,auth,token,now=Date.now},publicTrial){
 if(!(publicTrial?publicTrialRuntimeEnabled(env):trialPilotEnabled(env)&&uuid(env.KS_TRIAL_PILOT_OWNER_ID))||typeof token!=='string'||token.length>8192||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('trial_session_denied');
 const {data,error}=await auth.getUser(token),u=data?.user;
 if(error||!uuid(u?.id)||(!publicTrial&&u.id!==env.KS_TRIAL_PILOT_OWNER_ID)||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||(u.banned_until&&Date.parse(u.banned_until)>now()))throw Error('trial_session_denied');
 const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8')),t=Math.floor(now()/1000);
 if(claims.sub!==u.id||claims.iss!==issuer||claims.aud!=='authenticated'||claims.role!=='authenticated'||!uuid(claims.session_id)||!Number.isSafeInteger(claims.exp)||claims.exp<=t||claims.exp>t+7200)throw Error('trial_session_denied');
 const methods=Array.isArray(claims.amr)?claims.amr:[];
 const recentAuth=methods.some(m=>['password','otp','totp','oauth','sso'].includes(m?.method)&&Number.isSafeInteger(m.timestamp)&&m.timestamp<=t&&m.timestamp>=t-15*60);
 return {...u,sessionId:claims.session_id,tokenExpiration:claims.exp,recentAuth};
}
export async function withTrialWorker(options,action){return withWorker(options,action,false);}
export async function withPublicTrialWorker(options,action){return withWorker(options,action,true);}
async function withWorker({env={},auth,token,connect,now=Date.now},action,publicTrial){
 const enabled=()=>publicTrial?publicTrialRuntimeEnabled(env):trialPilotEnabled(env);
 const verify=publicTrial?verifyPublicTrialSession:verifyTrialSession;
 if(!enabled()||typeof connect!=='function'||typeof action!=='function')throw Error('trial_worker_locked');
 const first=await verify({env,auth,token,now});
 const ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8'),password=env.KS_TRIAL_WORKER_DB_PASSWORD;
 if(!ca.includes('-----BEGIN CERTIFICATE-----')||typeof password!=='string'||password.length<32)throw Error('trial_worker_locked');
 let client,closed=false,failed=false;
 try{
  client=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:publicTrial?'ks-trial-public':'ks-trial-pilot'});
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('trial_tls_required');
  const {rows:[v]}=await client.query('select current_user as role,session_user as session_role,current_database() as db');
  if(v?.role!==role||v.session_role!==role||v.db!=='postgres')throw Error('trial_worker_identity_required');
  const {rows:[ready]}=await client.query(publicTrial?'select ks_trial_execution_gateway.public_readiness() result':'select ks_trial_execution_gateway.readiness() result');
  if(!ready?.result?.guardInstalled||(publicTrial?ready.result.controlPresent!==true||typeof ready.result.activationEnabled!=='boolean':!ready.result.activationEnabled||ready.result.state!=='pilot_only'))throw Error('trial_db_locked');
  const getUser=async supplied=>{if(supplied!==token||closed||failed)throw Error('trial_session_denied');const u=await verify({env,auth,token,now});if(u.id!==first.id||u.sessionId!==first.sessionId||u.tokenExpiration!==first.tokenExpiration||u.email!==first.email||u.email_confirmed_at!==first.email_confirmed_at)throw Error('trial_session_changed');return u;};
  const invoke=async(name,i,p={})=>{
   try{
    if(closed||failed||!enabled())throw Error();
    if(publicTrial&&['admit','claim','dispatch_ok','authorize_dispatch','complete'].includes(name)&&(!publicTrialActivationEnabled(env)||ready.result.activationEnabled!==true))return false;
    const u=await getUser(token);if(i.ownerId!==u.id||i.sessionId!==u.sessionId||i.email!==u.email.trim().toLowerCase()||i.confirmedAt!==u.email_confirmed_at)throw Error();
    const ip=JSON.stringify(i),payload=JSON.stringify(p);if(Buffer.byteLength(ip)>2048||Buffer.byteLength(payload)>18000)throw Error();
    const {rows:[r]}=await client.query(publicTrial?'select ks_trial_execution_gateway.public_invoke($1::text,$2::jsonb,$3::jsonb) result':'select ks_trial_execution_gateway.invoke($1::text,$2::jsonb,$3::jsonb) result',[name,ip,payload]);if(!r||!Object.hasOwn(r,'result'))throw Error();return r.result;
   }catch{failed=true;throw Error('trial_worker_unavailable');}
  };
  const store={inspect:i=>invoke('inspect',i),...(publicTrial?{admit:i=>invoke('admit',i),notificationStatus:(a,i)=>invoke('notification_status',i,{attemptId:a}),claimPublic:(a,i,admissionId)=>invoke('claim',i,{attempt:a,admissionId})}:{claim:(a,i)=>invoke('claim',i,a)}),checkDispatch:(a,i)=>invoke('dispatch_ok',i,{attemptId:a}),authorizeDispatch:(a,i)=>invoke('authorize_dispatch',i,{attemptId:a}),markVerified:(a,i,v)=>invoke('verified',i,{attemptId:a,verification:v}),markUncertain:(a,i)=>invoke('uncertain',i,{attemptId:a}),complete:(a,i,v,u)=>invoke('complete',i,{attemptId:a,verification:v,username:u}),readLogin:(a,i)=>invoke('read_login',i,{attemptId:a}),prepareEmail:(a,i)=>invoke('prepare_email',i,{attemptId:a}),finishEmail:(a,i,messageId)=>invoke('finish_email',i,{attemptId:a,messageId})};
  return await action({store,auth:{getUser},identity:first,readiness:ready.result});
 }finally{closed=true;if(client)await client.end().catch(()=>{});}
}

// Administrator-only readiness probe: works with activation locked, never
// calls invoke(), reads customer data, sends email or reaches the provider.
export async function probeTrialWorker({env={},auth,token,connect,now=Date.now}){
 if(env.VERCEL_ENV!=='production'||!uuid(env.KS_LIVE_OPERATOR_ID)||typeof connect!=='function'||typeof token!=='string'||token.length>8192||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('trial_probe_denied');
 const {data,error}=await auth.getUser(token),u=data?.user;
 if(error||u?.id!==env.KS_LIVE_OPERATOR_ID||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||(u.banned_until&&Date.parse(u.banned_until)>now()))throw Error('trial_probe_denied');
 const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8')),t=Math.floor(now()/1000);
 if(claims.sub!==u.id||claims.iss!==issuer||claims.aud!=='authenticated'||claims.role!=='authenticated'||!uuid(claims.session_id)||!Number.isSafeInteger(claims.exp)||claims.exp<=t||claims.exp>t+7200)throw Error('trial_probe_denied');
 const ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8'),password=env.KS_TRIAL_WORKER_DB_PASSWORD;
 if(!ca.includes('-----BEGIN CERTIFICATE-----')||typeof password!=='string'||password.length<32)throw Error('trial_worker_locked');
 let client;
 try{
  client=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-trial-readiness'});
  if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('trial_tls_required');
  const {rows:[v]}=await client.query('select current_user as role,session_user as session_role,current_database() as db');
  if(v?.role!==role||v.session_role!==role||v.db!=='postgres')throw Error('trial_worker_identity_required');
  const {rows:[r]}=await client.query('select ks_trial_execution_gateway.readiness() result');
  if(!r?.result?.controlPresent||typeof r.result.activationEnabled!=='boolean'||typeof r.result.emailEnabled!=='boolean'||typeof r.result.guardInstalled!=='boolean')throw Error('trial_probe_invalid');
  return {state:'worker_connected',tlsVerified:true,workerRoleVerified:true,guardInstalled:r.result.guardInstalled,activationEnabled:r.result.activationEnabled,emailEnabled:r.result.emailEnabled,providerWrites:0,databaseWrites:0,emailsSent:0};
 }finally{if(client)await client.end().catch(()=>{});}
}

