// Staged one-order worker. No HTTP route or webhook invokes it.
import {randomUUID} from 'node:crypto';
import {createSavedExecutionDb,armed} from './ks-execution-db.js';
import {createSavedOperationalStore} from '../step12e/ks-operational-store.js';
import {issueSavedConsent,bindFreshExecution} from '../step12b/ks-saved-consent.js';
import {createReadinessWorker} from '../../_server/ks-saved-readiness-worker.js';
import {readVerifiedTokenClaims} from '../../_server/ks-private-worker-transport.js';
import {reviewSavedProviderSnapshot} from '../../_server/ks-saved-provider-review.js';
import {createPaidProviderAdapter} from '../../_server/ks-paid-provider.js';
import {createGuardedPaidExecutor} from '../../_server/ks-guarded-paid-executor.js';
import {creditUnits,issuePaidApproval} from '../../_server/ks-paid-approval.js';
import {buildPaidPlanMapping,validateMappedPackage} from '../../_server/ks-roomba-plan-mapping.js';
import {validatePaidSession} from '../../_server/ks-payment-validation.js';
import {verifySettledPaidIntent} from '../../_server/ks-paid-settlement.js';
const target='https://jvmaliylbifeboxavrox.supabase.co',owner='8406dc70-5e46-4202-ada6-05dd2a77aa59',request='bd67fcaa-e2f3-42d8-916e-19fd41bc57bf',origin='https://kristalstreams-gpcoviht9-djudge47-7683s-projects.vercel.app';
const fingerprint='f1cec4c8581d4e741450f3e1fe57160807cf8ee31e8c0f8db41efcff8bcbb326';
const stop=()=>{throw Error('saved_execution_scope_required');};
const call=async(url,headers,method='GET',body)=>{const r=await fetch(url,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(12000)});if(!r.ok){await r.body?.cancel();stop();}return r.json();};
function api(env){
 const key=env.SUPABASE_SERVICE_ROLE_KEY,stripe=env.STRIPE_SANDBOX_SECRET_KEY;
 if(!key||!(/^[sr]k_test_[A-Za-z0-9]+$/.test(stripe||''))||env.VITE_SUPABASE_URL!==target)stop();
 const headers={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
 return {
 async order(){
  const q=new URL(target+'/rest/v1/ks_checkout_requests');
  for(const [k,v] of Object.entries({select:'checkout_session_id,user_id,request_id,kind,livemode,return_origin,binding_version,tier,connections,amount_cents',user_id:'eq.'+owner,request_id:'eq.'+request,limit:'2'}))q.searchParams.set(k,v);
  const rows=await call(q,headers),o=rows?.[0];
  if(!Array.isArray(rows)||rows.length!==1||o.user_id!==owner||o.request_id!==request||o.kind!=='new_service'||o.livemode!==false||o.return_origin!==origin||o.binding_version!==1||o.tier!=='bronze'||o.connections!==1||o.amount_cents!==2000||!/^cs_test_[A-Za-z0-9]+$/.test(o.checkout_session_id))stop();
  const u=new URL(target+'/rest/v1/ks_payment_receipts');
  for(const [k,v] of Object.entries({select:'checkout_session_id,payment_intent_id,user_id,tier,connections,amount_cents,livemode,activated',checkout_session_id:'eq.'+o.checkout_session_id,user_id:'eq.'+owner,limit:'2'}))u.searchParams.set(k,v);
  const a=await call(u,headers),r=a?.[0];if(!Array.isArray(a)||a.length!==1||r.checkout_session_id!==o.checkout_session_id||r.user_id!==owner||r.livemode!==false||r.activated!==false||r.tier!=='bronze'||r.connections!==1||r.amount_cents!==2000||!/^pi_[A-Za-z0-9]+$/.test(r.payment_intent_id))stop();
  return {sessionId:r.checkout_session_id,intentId:r.payment_intent_id};
 },
 async payment(order){
  if(!/^cs_test_[A-Za-z0-9]+$/.test(order.sessionId))stop();
  const u=new URL('https://api.stripe.com/v1/checkout/sessions/'+order.sessionId);u.searchParams.append('expand[]','payment_intent.latest_charge');
  const s=await call(u,{Authorization:'Bearer '+stripe}),p=validatePaidSession(s,false,owner);verifySettledPaidIntent(s,p,false);
  if(p.sessionId!==order.sessionId||p.intentId!==order.intentId||p.tier!=='bronze'||p.connections!==1||p.cents!==2000||p.days!==30||s.client_reference_id!==owner||s.metadata.checkout_request_id!==request||s.metadata.checkout_binding_version!=='1'||s.metadata.purchase_kind!=='new_service')stop();return s;
 },
 async assertNewCustomer(){if(await call(target+'/rest/v1/rpc/ks_assert_preview_new_customer',{...headers,'Content-Type':'application/json'},'POST',JSON.stringify({p_user_id:owner}))!==true)stop();}
 };
}
function selectedSnapshot(snapshot,now){
 reviewSavedProviderSnapshot(snapshot,now);
 const entry=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snapshot.checkedAt).toISOString(),packages:snapshot.packages}).entries.find(x=>x.tier==='bronze'&&x.connections===1);
 const currentPackage=snapshot.packages.find(x=>x.id===entry?.provider.id),selected=validateMappedPackage(entry,currentPackage);
 if(entry.provider.fingerprint!==fingerprint||selected.id!=='2'||selected.bouquetIds.length!==110||creditUnits(selected.credits)!==1000000n)stop();
 return {entry,currentPackage,selected,evidence:{checkedAt:snapshot.checkedAt,balanceUnits:String(creditUnits(snapshot.account.credits))}};
}
export function createOneOrderWorker({env=process.env}={}){
 return async({authorization,confirmation,expectedBalanceUnits}={})=>{
  // Lock checked before constructing any provider or database adapter.
  if(!armed(env))return {state:'locked',mayDispatch:false};
  if(confirmation!=='SPEND 1 CREDIT'||typeof expectedBalanceUnits!=='string'||!/^[1-9]\d{0,12}$/.test(expectedBalanceUnits))return {state:'approval_required',mayDispatch:false};
  let reservationStarted=false,sent=false,stage='administrator_readiness';
  try{
   const gate=await createReadinessWorker({env})({method:'GET',authorization});
   if(gate.status!==200||gate.body.administratorVerified!==true||gate.body.sandboxSettlementVerified!==true||gate.body.sandboxOrderReady!==true)return {state:'authorization_or_order_unavailable',mayDispatch:false};
   stage='administrator_token';
   const claims=readVerifiedTokenClaims(authorization.slice(7));
   stage='administrator_session_lifetime';
   if(claims.sub===owner||claims.exp*1000<=Date.now()+180000)stop();
   stage='backend_configuration'; const backend=api(env);
   stage='worker_configuration'; const db=createSavedExecutionDb({env});
   stage='provider_configuration'; const provider=createPaidProviderAdapter({env});
   stage='saved_order'; const order=await backend.order();
   stage='exact_stripe_binding'; const session=await backend.payment(order);
   stage='new_customer'; await backend.assertNewCustomer();
   stage='provider_snapshot'; const first=await provider.snapshot(),now=Date.now();
   stage='provider_package_binding'; const review=selectedSnapshot(first,now);
   if(review.evidence.balanceUnits!==expectedBalanceUnits) return {state:'balance_changed',mayDispatch:false};
   const scope={ownerId:owner,approverId:claims.sub,authSessionId:claims.session_id,requestId:request,policyId:randomUUID(),attemptId:randomUUID(),...order,resellerId:String(first.account.id),packageId:'2',packageFingerprint:fingerprint,amountCents:2000,tier:'bronze',connections:1,costUnits:'1000000',environment:'preview',origin};
   stage='consent_binding';
   const consent=issueSavedConsent({scope,evidence:review.evidence,confirmation},env,now);
   stage='approval_binding';
   const approval=issuePaidApproval({session,ownerId:owner,approverId:claims.sub,entry:review.entry,currentPackage:review.currentPackage,account:first.account,checkedAt:first.checkedAt},env,now);
   const approvalPayload=JSON.parse(Buffer.from(approval.token.split('.')[0],'base64url').toString('utf8'));
   stage='operational_store_configuration';
   const storage=createSavedOperationalStore({db,claims,scope,consentToken:consent.token,env});
   stage='reservation_commit'; reservationStarted=true;
   const reserved=await storage.reserve(review.evidence,review.selected.bouquetIds);
   let latest,authorized=false;
   const exec=createGuardedPaidExecutor({env,store:{
     load:()=>{stage='load_reserved_candidate';return storage.load();},assertNewCustomer:()=>{stage='customer_recheck';return backend.assertNewCustomer();},
     async begin(attempt,a){
      stage='fresh_approval_binding';
      if(!latest||attempt.attempt_id!==scope.attemptId||a.approverId!==scope.approverId||a.resellerId!==scope.resellerId||a.costUnits!=='1000000'||a.balanceUnits!==expectedBalanceUnits)stop();
      const proof=bindFreshExecution({token:consent.token,scope,evidence:latest,approvalToken:approval.token,claimId:reserved.claimId},env).proof;
      stage='handoff_commit';
      const h=await storage.handoff({evidence:latest,approvalToken:approval.token,proof,approvalId:approvalPayload.nonce,approvalExpiry:approvalPayload.expires});
      authorized=h.state==='dispatching'&&h.replayed===false&&h.mayDispatch===true;
      return authorized;
     },
     verified:(attempt,line)=>{stage='provider_proof_commit';return storage.record(line,attempt.username_hash);},reconcile:()=>storage.reconcile(),complete:(_attempt,username)=>{stage='completion_commit';return storage.complete(username);}
    },payments:{retrieve:id=>{stage='payment_recheck';if(id!==order.sessionId)stop();return backend.payment(order);}},
    provider:{
     async snapshot(){stage='fresh_provider_snapshot';const s=await provider.snapshot();latest=selectedSnapshot(s,Date.now()).evidence;if(String(s.account.id)!==scope.resellerId||latest.balanceUnits!==expectedBalanceUnits)stop();return s;},
     async create(selected,login){stage='single_provider_request';if(!authorized||sent||!armed(env)||Date.now()>=consent.expiresAt||claims.exp*1000<=Date.now())stop();sent=true;return provider.create(selected,login);},
     line:(...args)=>{stage='provider_line_verification';return provider.line(...args);},account:()=>{stage='provider_balance_verification';return provider.account();}
    }});
   const out=await exec({attemptId:scope.attemptId,ownerId:owner,approverId:claims.sub,approvalToken:approval.token,confirmed:true});
   return {state:out.state,replayed:out.replayed===true,providerRequestAttempted:sent,mayDispatch:false,...(out.state==='credentials_ready'?{}:{stage})};
  }catch{return {state:reservationStarted?'reconciliation_required':'preflight_blocked',stage,providerRequestAttempted:sent,mayDispatch:false};}
 };
}
