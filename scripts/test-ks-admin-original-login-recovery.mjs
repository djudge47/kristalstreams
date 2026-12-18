import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createAdminOriginalLoginRecovery} from '../_server/ks-admin-original-login-recovery.js';
import {sealStreamingLogin} from '../payment-release/_server/ks-live-login-envelope.js';
import {getPlan} from '../payment-release/_server/ks-payment-validation.js';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const actor=id(1),owner=id(2),customerId=id(3),attemptId=id(4),sessionId='cs_live_fixture',intentId='pi_fixture';
const now=()=>Date.parse('2026-12-18T17:00:00Z');
const key=Buffer.alloc(32,8).toString('base64');
const env={VERCEL_ENV:'production',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_CREDENTIAL_ENABLED:'true',KS_LIVE_PAYMENT_STATUS_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',
 KS_LIVE_OPERATOR_ID:actor,KS_CRM_RECOVERY_LINE_ID:'123',KS_CRM_RECOVERY_UNTIL:'2026-12-19T17:00:00Z',VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',
 VITE_SUPABASE_ANON_KEY:'fixture-anon',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',STRIPE_SECRET_KEY:'sk_live_fixture',KS_LIVE_LOGIN_ENCRYPTION_KEY:key,KS_LIVE_LOGIN_KEY_ID:'fixtureV1'};
const original={username:'ks_fixtureoriginal',password:'aaabbbcccdddeeefffggghhhiii'};
const envelope=sealStreamingLogin(original,{environment:'production',ownerId:owner,attemptId,sessionId},{KS_LOGIN_ENCRYPTION_KEY:key,KS_LOGIN_KEY_ID:'fixtureV1'});
const plan=getPlan('bronze',1);
const user={id:actor,email:'djudge47@gmail.com',is_anonymous:false,email_confirmed_at:'2026-01-01T00:00:00Z'};
const customer={id:customerId,source:'roomba_live_paid',external_id:123,username:original.username};
const portal={customer_id:customerId,user_id:owner,external_id:123};
const receipt={id:id(5),customer_id:customerId,reference:sessionId,amount:plan.cents/100,payment_status:'paid',payment_method:'stripe_checkout'};
const read={accountId:owner,reference:sessionId,attemptId,state:'credentials_ready',expiresAt:'2027-01-18T17:00:00Z',usernameHash:createHash('sha256').update(original.username).digest('hex'),envelope};
const paid={id:sessionId,client_reference_id:owner,livemode:true,mode:'payment',status:'complete',payment_status:'paid',currency:'usd',amount_total:plan.cents,amount_subtotal:plan.cents,
 metadata:{user_id:owner,plan:plan.tier,connections:String(plan.connections),interval:plan.interval,duration_days:String(plan.days),price:String(plan.cents/100)},
 payment_intent:{id:intentId,status:'succeeded',livemode:true,currency:'usd',amount:plan.cents,amount_received:plan.cents,latest_charge:{id:'ch_fixture',livemode:true,payment_intent:intentId,currency:'usd',amount:plan.cents,paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
async function run(o={}){
 const queries=[],stripeCalls=[],rpcCalls=[];
 const route=createAdminOriginalLoginRecovery({env:{...env,...o.env},now,
 createClient(url,k){assert.equal(url,env.VITE_SUPABASE_URL);
  if(k===env.VITE_SUPABASE_ANON_KEY)return{auth:{async getUser(token){assert.equal(token,'fixture-token');return{data:{user:{...user,...o.user}},error:null};}},
    from(table){assert.equal(table,'iptv_customers');return query(table,{...customer,...o.customer});}};
  assert.equal(k,env.SUPABASE_SERVICE_ROLE_KEY);
  return {from(table){assert.ok(['ks_crm_portal_links','iptv_payments'].includes(table),'private tables may not be queried directly');return query(table,table==='ks_crm_portal_links'?{...portal,...o.portal}:{...receipt,...o.receipt});},
   async rpc(name,args){assert.equal(args.p_owner,owner);rpcCalls.push(name);if(name==='ks_find_live_login_reference')return{data:{accountId:owner,reference:sessionId,...o.reference},error:null};assert.equal(name,'ks_read_verified_live_login');assert.equal(args.p_reveal,true);assert.equal(args.p_session,sessionId);assert.equal(args.p_intent,intentId);return{data:{...read,...o.rpc},error:null};}};
  function query(table,row){assert.ok(row);queries.push(table);return{select(columns){assert.ok(!columns.includes('envelope')&&!columns.includes('password'));return this;},
   eq(field,value){assert.equal(value,table==='iptv_payments'?sessionId:customerId);assert.equal(field,table==='iptv_payments'?'reference':table==='iptv_customers'?'id':'customer_id');return this;},async maybeSingle(){return{data:table==='iptv_payments'&&o.duplicatePayment?null:row,error:table==='iptv_payments'&&o.duplicatePayment?{code:'PGRST116'}:null};}};}
 },
 bindingFactory:()=>({async load(id){assert.equal(id,sessionId);return{userId:owner,sessionId,livemode:true,...plan};}}),
 stripeFactory:k=>{assert.equal(k,'sk_live_fixture');return{checkout:{sessions:{async retrieve(id,opts){assert.equal(id,sessionId);assert.deepEqual(opts.expand,['payment_intent.latest_charge']);stripeCalls.push(id);return {...paid,...o.paid};}}}};},
 verifyIntent:async()=>({kind:'new_service',newServiceAttested:true,receiptOnly:true,sessionId,userId:owner})});
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await route({method:o.method??'POST',query:{view:'original-login-recovery',...o.query},body:{customerId,confirmation:'SHOW ORIGINAL STREAMING LOGIN',...o.body},
 headers:{authorization:'Bearer fixture-token','content-type':'application/json',origin:'https://kristalstream.com',...o.headers}},res);
 assert.match(res.headers['Cache-Control'],/no-store/);
 if(res.code!==200)assert.ok(!JSON.stringify(res.body).includes(original.password));
 return {res,queries,stripeCalls,rpcCalls};
}
const success=await run();assert.equal(success.res.code,200);assert.deepEqual(success.res.body,{customerId,lineId:'123',original:true,login:original});
assert.deepEqual(success.queries,['iptv_customers','ks_crm_portal_links','iptv_payments','ks_crm_portal_links','iptv_payments']);assert.equal(success.stripeCalls.length,2);assert.deepEqual(success.rpcCalls,['ks_find_live_login_reference','ks_read_verified_live_login']);
for(const [overrides,status] of [[{env:{VERCEL_ENV:'preview'}},404],[{env:{KS_CRM_RECOVERY_UNTIL:'2026-12-18T16:00:00Z'}},404],[{env:{KS_CRM_RECOVERY_LINE_ID:''}},404],
 [{method:'GET'},405],[{headers:{origin:'https://evil.invalid'}},403],[{headers:{authorization:''}},401],[{body:{confirmation:'wrong'}},400],[{query:{extra:'x'}},400],
 [{user:{id:owner}},403],[{user:{is_anonymous:true}},403],[{user:{email_confirmed_at:null}},403],[{user:{banned_until:'2026-12-19T17:00:00Z'}},403],[{customer:{external_id:124}},404],[{customer:{source:'panel_screenshot_import'}},404]]){
 const result=await run(overrides);assert.equal(result.res.code,status);assert.equal(result.rpcCalls.length,0);assert.equal(result.stripeCalls.length,0);
}
for(const overrides of [{portal:{external_id:124}},{portal:{customer_id:id(9)}},{reference:{accountId:id(9)}},{receipt:{customer_id:id(9)}},{receipt:{payment_status:'unpaid'}},{receipt:{payment_method:'cash'}},{receipt:{amount:1}},{duplicatePayment:true},{paid:{payment_status:'unpaid'}},{paid:{payment_intent:{...paid.payment_intent,latest_charge:{...paid.payment_intent.latest_charge,refunded:true}}}},
 {rpc:{attemptId:id(9)}},{rpc:{usernameHash:'0'.repeat(64)}},{rpc:{envelope:{...envelope,tag:Buffer.alloc(16).toString('base64')}}},{customer:{username:'different_saved_user'}}]){
 const result=await run(overrides);assert.equal(result.res.code,503);
}
console.log('PASS: original streaming login recovery exact admin/line/unique payment reference/envelope; protected tables never queried, expired gate, cross-origin and unauthorized denials, no provider or database writes');
