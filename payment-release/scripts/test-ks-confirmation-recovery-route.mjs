import assert from 'node:assert/strict';
import {createRecoveryOperatorRoute,combineOperatorHandlers,recoveryRouteEnabled} from '../_server/ks-confirmation-recovery-route.js';
import {recoveryReviewDigest} from '../_server/ks-confirmation-recovery-preview.js';
const time=Date.parse('2026-12-25T20:00:00Z'),now=()=>time;
const sessionId='cs_live_FixtureOnly',actor='11111111-1111-4111-8111-111111111111',session='22222222-2222-4222-8222-222222222222',owner='33333333-3333-4333-8333-333333333333';
const token='fixture.'+Buffer.from(JSON.stringify({sub:actor,iss:'https://jvmaliylbifeboxavrox.supabase.co/auth/v1',aud:'authenticated',role:'authenticated',session_id:session,exp:Math.floor(time/1000)+3600})).toString('base64url')+'.signature';
const env={VERCEL_ENV:'production',KS_LIVE_RUNTIME_ENABLED:'true',KS_CONFIRMATION_RECOVERY_ENABLED:'true',KS_CONFIRMATION_RECOVERY_ROUTE_ENABLED:'true',KS_LIVE_EMAIL_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_CONFIRMATION_RECOVERY_SESSION_ID:sessionId,KS_CONFIRMATION_RECOVERY_UNTIL:new Date(time+3600000).toISOString(),KS_CONFIRMATION_RECOVERY_OPERATOR_ID:actor,KS_LIVE_WORKER_DB_CA_B64:Buffer.from('-----BEGIN CERTIFICATE-----fixture').toString('base64'),KS_CONFIRMATION_RECOVERY_DB_PASSWORD:'fixture'.repeat(8),KS_LIVE_RESEND_API_KEY:'re_FixtureOnly_123456789'};
const headers={'x-ks-confirmation-recovery':'1',origin:'https://www.kristalstream.com','content-type':'application/json',authorization:'Bearer '+token};
const record={sessionId,ownerId:owner,intentId:'pi_FixtureOnly',amountCents:2000,tier:'bronze',connections:1,orderState:'setup_complete',loginEligible:true,linkVerified:true,originalAccepted:false,originalAttemptAt:new Date(time-48*3600000).toISOString(),expiresAt:new Date(time+86400000).toISOString(),recipient:'fixture@example.invalid',verifiedRecipient:'fixture@example.invalid'};
const digest=recoveryReviewDigest(record);
const payment={id:sessionId,livemode:true,mode:'payment',status:'complete',payment_status:'paid',client_reference_id:owner,currency:'usd',amount_total:2000,amount_subtotal:2000,
 metadata:{user_id:owner,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},payment_intent:{id:record.intentId,livemode:true,status:'succeeded',currency:'usd',amount:2000,amount_received:2000,latest_charge:{id:'ch_Fixture',livemode:true,payment_intent:record.intentId,amount:2000,currency:'usd',paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
const body=(operation,reviewDigest=digest)=>operation==='inspect'?{operation}:{operation,reviewDigest,confirmation:operation==='approve'?'REVIEWED ORIGINAL EMAIL':'SEND ONE CONFIRMATION'};
let n=0;
const check=async(name,fn)=>{await fn();n++;console.log('PASS '+name);};
function fixture(overrides={}){
 const state={calls:0,closed:0,sends:0,review:null,dispatch:null,claims:0,authValid:true};
 const auth={getUser:async t=>({data:{user:{id:t===token&&state.authValid?actor:owner,is_anonymous:false,email_confirmed_at:new Date(time-1000).toISOString()}}})};
 const client={connection:{stream:{encrypted:true,authorized:true}},end:async()=>{state.closed++;},query:async(sql,args)=>{
  if(sql.startsWith('select current_user'))return {rows:[{role:'ks_confirmation_recovery_worker',session_role:'ks_confirmation_recovery_worker',db:'postgres'}]};
  assert.equal(args[0],actor);assert.equal(args[1],session);assert.equal(args[3],sessionId);
  let v;
  if(sql.includes('.read_order('))v=state.dispatch?{recoveryState:state.dispatch}:{record,review:state.review};
  else if(sql.includes('.approve_order(')){assert.equal(args[5],digest);state.review={approved:true,providerSearchReviewed:true,originalAcceptanceFound:false,approverId:actor,approvedAt:new Date(time).toISOString(),digest};v=true;}
  else if(sql.includes('.claim_order(')){assert.equal(args[4],digest);state.claims++;state.dispatch='claimed';v={claimed:true,digest,claimId:session};}
  else if(sql.includes('.finish_order(')){state.dispatch='accepted';v=true;}
  else if(sql.includes('.uncertain_order(')){state.dispatch='uncertain';v=null;}
  else throw Error('unexpected SQL');
  return {rows:[{v}]};
 }};
 const dependencies=async()=>{state.calls++;return {auth,connect:async()=>client,payments:{retrieve:async()=>payment},fetchImpl:async(url,opts)=>{state.sends++;assert.equal(url,'https://api.resend.com/emails');assert.equal(JSON.parse(opts.body).to[0],record.recipient);return {ok:true,json:async()=>({id:'fixture_receipt'})};}};};
 const handler=createRecoveryOperatorRoute({env:{...env,...overrides},now,dependencies});
 const invoke=async(b,extra={})=>{const result={headers:{}};const res={setHeader(k,v){result.headers[k]=v;},status(s){result.code=s;return this;},json(v){result.body=v;return this;}};
 await handler({method:'POST',headers,body:b,...extra},res);return result;};
 return {state,invoke,handler};
}
await check('default and preview gates deny without dependencies',async()=>{for(const x of [{KS_CONFIRMATION_RECOVERY_ENABLED:'false'},{VERCEL_ENV:'preview'},{KS_LIVE_PAYMENTS_ENABLED:'true'},{KS_CONFIRMATION_RECOVERY_ROUTE_ENABLED:'false'}]){const f=fixture(x);assert.equal((await f.invoke(body('inspect'))).code,503);assert.equal(f.state.calls,0);}});
await check('missing or expired window and order pin denied',async()=>{for(const x of [{KS_CONFIRMATION_RECOVERY_UNTIL:''},{KS_CONFIRMATION_RECOVERY_UNTIL:new Date(time-1).toISOString()},{KS_CONFIRMATION_RECOVERY_UNTIL:new Date(time+7200001).toISOString()},{KS_CONFIRMATION_RECOVERY_SESSION_ID:''}])assert.equal(recoveryRouteEnabled({...env,...x},now),false);});
await check('method, origin and auth gates precede dependency creation',async()=>{const f=fixture();for(const x of [{method:'GET'},{headers:{...headers,origin:'https://example.invalid'}},{headers:{...headers,authorization:''}},{headers:{...headers,'x-ks-confirmation-recovery':'0'}}])assert.ok((await f.invoke(body('inspect'),x)).code>=400);assert.equal(f.state.calls,0);});
await check('cannot supply session ID, email or arbitrary operation',async()=>{const f=fixture();for(const b of [{...body('inspect'),sessionId:'cs_live_Other'},{...body('send'),to:'other@example.invalid'},{operation:'notify'},{...body('send'),confirmation:'yes'}])assert.equal((await f.invoke(b)).code,400);assert.equal(f.state.calls,0);});
await check('missing shared TLS CA or dedicated password fails closed, no legacy password fallback',async()=>{for(const x of [{KS_LIVE_WORKER_DB_CA_B64:''},{KS_CONFIRMATION_RECOVERY_DB_PASSWORD:'',KS_LIVE_WORKER_DB_PASSWORD:'fixture'.repeat(8)}]){const f=fixture(x);assert.equal((await f.invoke(body('inspect'))).body.status,'requires_review');assert.equal(f.state.sends,0);}});
await check('authenticated operator required',async()=>{const f=fixture();f.state.authValid=false;assert.equal((await f.invoke(body('inspect'))).body.status,'requires_review');assert.equal(f.state.sends,0);});
await check('real wrapper inspect returns safe summary and approval does not send',async()=>{const f=fixture();const r=await f.invoke(body('inspect'));assert.deepEqual(r.body,{status:'review_required',reviewDigest:digest,amountCents:2000,tier:'bronze',connections:1,expiresAt:record.expiresAt});assert.match(r.headers['Cache-Control'],/no-store/);assert.equal((await f.invoke(body('approve'))).body.status,'approved');assert.equal(f.state.sends,0);});
await check('send with no review fails; mismatched explicit digest fails after approval',async()=>{const f=fixture();assert.equal((await f.invoke(body('send'))).body.status,'requires_review');await f.invoke(body('approve'));assert.equal((await f.invoke(body('send','a'.repeat(64)))).body.status,'requires_review');assert.equal(f.state.claims,0);assert.equal(f.state.sends,0);});
await check('one explicit bound send and no duplicate dispatch on repeat',async()=>{const f=fixture();await f.invoke(body('approve'));assert.equal((await f.invoke(body('send'))).body.status,'accepted');assert.equal((await f.invoke(body('send'))).body.status,'accepted');assert.equal(f.state.sends,1);assert.equal(f.state.claims,1);assert.equal(f.state.dispatch,'accepted');assert.equal(f.state.closed,3);});
await check('legacy route unchanged without marker and marked requests never fall through',async()=>{let a=0,b=0;const h=combineOperatorHandlers(()=>++a,()=>++b);h({headers:{}},{});h({headers:{'x-ks-confirmation-recovery':'bad'}},{});assert.deepEqual([a,b],[1,1]);});
await check('errors and response extras never expose private details',async()=>{let result;const res={setHeader(){},status(){return this;},json(x){result=x;}};const h=createRecoveryOperatorRoute({env,now,dependencies:async()=>({}),run:async()=>({status:'accepted',recipient:'fixture@example.invalid',secret:'fixture'})});await h({method:'POST',headers,body:body('send')},res);assert.deepEqual(result,{status:'accepted'});});
console.log('PASS '+n+' operator route checks; synthetic auth, payment, database and email only.');
