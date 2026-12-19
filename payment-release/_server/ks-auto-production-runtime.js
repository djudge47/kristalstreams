// Production composition: reuse the verified Stripe, Roomba, email and
// encryption configuration. One new secret only: dedicated worker password.
// No HTTP registration or scheduler is enabled by this module.
import {paidChoiceProductionEnabled,paidChoiceDatabaseReady,approvedPaidChoiceBouquets,selectPaidChoiceBouquets} from './ks-paid-choice-production-gates.js';
import {createProductionPaidChoiceClaimScope} from './ks-paid-choice-claim-scope-rehearsal.js';
import {automaticProductionEnabled} from './ks-live-worker-contract.js';
import {createProductionAutomaticTick,createProductionPaidChoiceAutomaticTick} from './ks-auto-scheduled-candidate.js';
import {createProductionExecutionStore} from './ks-live-execution-store.js';
import {createLiveProvisioningReview} from './ks-live-provisioning-review.js';
import {createLiveProviderExecution,createProductionPaidChoiceProviderExecution} from './ks-live-provider-execution.js';
import {createProductionConfirmationSender} from './ks-live-confirmation-sender.js';
import {createLiveResendTransport} from './ks-live-resend-transport.js';
import {runtimeDependencies,connectWorker} from './ks-production-runtime.js';
const role='ks_auto_order_worker';
const operations={ks_reserve_live_provisioning:'reserve',ks_load_live_provisioning:'load',ks_verify_live_provisioning:'verify',ks_uncertain_live_provisioning:'uncertain',ks_commit_live_paid_setup:'complete'};
export function createProductionAutomaticRuntime({env=process.env,dependencies=runtimeDependencies,connect=connectWorker,providerFactory=createLiveProviderExecution,choiceProviderFactory=createProductionPaidChoiceProviderExecution,sendFactory=createLiveResendTransport,now=Date.now}={}){
 return async function run(){
  if(!automaticProductionEnabled(env))return {state:'locked'};
  const mixed=paidChoiceProductionEnabled(env);
  if(env.KS_PAID_CHOICE_ENABLED==='true'&&!mixed)return {state:'configuration_locked'};
  if(mixed){try{approvedPaidChoiceBouquets(env);}catch{return {state:'configuration_locked'};}}
  const password=env.KS_AUTO_WORKER_DB_PASSWORD,ca=Buffer.from(env.KS_LIVE_WORKER_DB_CA_B64||'','base64').toString('utf8'),key=env.KS_LIVE_APPROVAL_KEY;
  if(!/^[a-f0-9]{96}$/.test(password||'')||!ca.includes('-----BEGIN CERTIFICATE-----')||! /^[A-Za-z0-9+/]{43}=$/.test(key||'')||key===env.KS_LIVE_LOGIN_ENCRYPTION_KEY||key===env.KS_LOGIN_ENCRYPTION_KEY||password===env.KS_LIVE_WORKER_DB_PASSWORD)return {state:'configuration_locked'};
  const approvalKey=Buffer.from(key,'base64');
  if(approvalKey.length!==32||approvalKey.toString('base64')!==key)return {state:'configuration_locked'};
  let client,claim,credentialVersion,reviewedAt,failed=false;
  try{
   const {admin,stripe}=dependencies(env);
   client=await connect({host:'aws-0-us-east-2.pooler.supabase.com',port:5432,database:'postgres',user:role+'.jvmaliylbifeboxavrox',password,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:10000,application_name:'ks-auto-runtime'});
   if(client.connection?.stream?.encrypted!==true||client.connection?.stream?.authorized!==true)throw Error('tls_required');
   const {rows:[identity]}=await client.query('select current_user as role,session_user as session_role,current_database() as db');
   if(identity?.role!==role||identity.session_role!==role||identity.db!=='postgres')throw Error('worker_identity_required');
   if(mixed&&!await paidChoiceDatabaseReady(client,env))return {state:'configuration_locked'};
   const query=async(sql,args=[])=>{
    if(failed||!automaticProductionEnabled(env))throw Error('automatic_runtime_locked');
    try{const {rows:[r]}=await client.query(sql,args);if(!r||!Object.hasOwn(r,'v'))throw Error('gateway_response');return r.v;}catch(e){failed=true;throw e;}
   };
   const invoke=(operation,args={})=>query('select ks_auto_execution_gateway.invoke_claim($1::uuid,$2::text,$3::jsonb) as v',[claim.claimId,operation,JSON.stringify(args)]);
   const payments={retrieve:(...args)=>stripe.checkout.sessions.retrieve(...args)};
   const provider=providerFactory({env,now});
   const readReview=createLiveProvisioningReview({admin,payments,provider,now});
   const review=async(args)=>{const r=await readReview(args);reviewedAt=now();return mixed&&credentialVersion===2?{...r,bouquetIds:selectPaidChoiceBouquets(r.bouquetIds,env)}:r;};
   const notify=async(session)=>{
    if(session!==claim.sessionId||!automaticProductionEnabled(env))return {status:'locked'};
    const notificationClient={async rpc(name,args){
     try{const op=name==='ks_prepare_verified_live_confirmation'?'prepare':name==='ks_finish_live_confirmation'?'finish':null;if(!op)throw Error('notification_operation_denied');return {data:await query('select ks_auto_execution_gateway.notify_claim($1::uuid,$2::text,$3::jsonb) as v',[claim.claimId,op,JSON.stringify(args)])};}catch{return {error:true};}
    }};
    return createProductionConfirmationSender({env,admin:notificationClient,payments,send:sendFactory({env}),now})(session);
   };
   return await (mixed?createProductionPaidChoiceAutomaticTick:createProductionAutomaticTick)({env,now,approvalKey,payments,review,notify,
    claimNext:async()=>{claim=await query('select ks_auto_execution_gateway.claim_next() as v');if(mixed&&claim?.state==='claimed_no_dispatch'){credentialVersion=await query('select ks_paid_choice_private.activation_version_for_claim($1::uuid) as v',[claim.claimId]);if(![1,2].includes(credentialVersion))throw Error('paid_choice_version_unknown');}return claim;},
    readPolicy:async r=>{const p=await query('select ks_auto_execution_gateway.read_policy($1::uuid,$2::text) as v',[claim.claimId,r.resellerId]);return p?.packageId===r.packageId&&p?.packageFingerprint===r.packageFingerprint?p:null;},
    makeScope:async({claim:bound,policyRevision})=>{
     if(bound.claimId!==claim.claimId)throw Error('claim_binding_required');
     if(mixed)return createProductionPaidChoiceClaimScope({env,claim,policyRevision,query,admin,stripe,provider:credentialVersion===2?choiceProviderFactory({env,now}):provider,reviewedAt:()=>reviewedAt,expectedVersion:credentialVersion});
     const scoped={async rpc(name,args){try{
      if(name==='ks_begin_live_provisioning')return {data:await query('select ks_auto_execution_gateway.begin_claim($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::uuid,$7::text,$8::timestamptz,$9::bigint,$10::timestamptz) as v',[claim.claimId,args.p_attempt,args.p_claim,args.p_owner,args.p_digest,policyRevision,args.p_approval_hash,args.p_expires_at,args.p_balance,new Date(reviewedAt).toISOString()])};
      if(!Object.hasOwn(operations,name))throw Error('operation_denied');
      return {data:await invoke(operations[name],args)};
     }catch{return {error:true};}}};
     return {provider,store:createProductionExecutionStore({env,client:scoped}),checkDispatch:()=>invoke('check_dispatch')};
    }})()
   ;
  }catch{return {state:'requires_review'};}
  finally{if(client)await client.end().catch(()=>{});}
 };
}

