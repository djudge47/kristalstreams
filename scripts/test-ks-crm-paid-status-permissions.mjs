import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerStatusHandler } from '../_server/ks-roomba-customer-status.js';

const id='11111111-1111-4111-8111-111111111111', owner='22222222-2222-4222-8222-222222222222';
const attempt='33333333-3333-4333-8333-333333333333';
const now=()=>Date.parse('2030-01-01T00:00:00Z');
const env={VERCEL_ENV:'production',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'false',
 VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture-anon',
 SUPABASE_SERVICE_ROLE_KEY:'fixture-service',ROOMBA_PREVIEW_SECRET:'fixture-only'};
function fixture({bindingError=null,bindingMissing=false,wrongBinding=false,renamed=false,wrongReseller=false,wrongLine=false,accountRejected=false,kind='roomba_live_paid'}={}){
 const calls=[];
 const row={id,external_id:'1234',username:'fixture_saved',source:kind};
 const b={attempt_id:attempt,checkout_session_id:'cs_live_fixture0123',payment_intent_id:'pi_fixture0123',user_id:owner,customer_id:id};
 const a={...b,provider_line_id:wrongBinding?'1235':'1234',reseller_id:'8765',state:'credentials_ready'};
 const k={customer_id:id,user_id:owner,external_id:'1234'};
 const from=(table)=>({select:()=>({eq:()=>({maybeSingle:async()=>{
  calls.push('db-read:'+table);
  if(table==='iptv_customers')return {data:row,error:null};
  if(table==='ks_live_billing_bindings')return {data:bindingError||bindingMissing?null:b,error:bindingError};
  if(table==='ks_live_provisioning_attempts')return {data:a,error:null};
  if(table==='ks_crm_portal_links')return {data:k,error:null};
  throw Error('unexpected read');
 }})})});
 const createClient=()=>({auth:{getUser:async()=>({data:{user:{id:owner,is_anonymous:false,email_confirmed_at:'2029-01-01',email:'djudge47@gmail.com'}},error:null})},from});
 const readFactory=({readAction,lineId})=>async(req,res)=>{
  assert.equal(req.method,'GET');calls.push('xui:'+readAction);
  const base={transport:'fixie',mode:'read-only',databaseWrites:false};
  if(readAction==='user_info')return res.status(200).json({...base,status:accountRejected?'invalid':'connected',account:{id:'8765'}});
  assert.equal(readAction,'get_line');assert.equal(lineId,'1234');
  return res.status(200).json({...base,status:'line_ready',line:{id:wrongLine?'1235':'1234',
   username:renamed?'fixture_renamed':'fixture_saved',resellerId:wrongReseller?'8766':'8765',
   expiresAt:'2031-01-01T00:00:00Z',connections:3,trial:false,enabled:true,adminEnabled:true}});
 };
 const handler=createCustomerStatusHandler({createClient,env,now,readFactory,productionReadOnly:true});
 return {calls,run:async()=>{let code,body;await handler({method:'GET',headers:{authorization:'Bearer fixture-user'},query:{customerId:id}},{setHeader(){},status(v){code=v;return this;},json(v){body=v;return this;}});return {code,body};}};
}
const denied={code:'42501'};
test('permission denial preserves strict live account and exact saved line identity check',async()=>{
 const f=fixture({bindingError:denied}); const r=await f.run();
 assert.equal(r.code,200);assert.equal(r.body.databaseWrites,false);assert.equal(r.body.cached,false);
 assert.equal(r.body.line.username,'fixture_saved');assert.equal(r.body.line.identityCheck,undefined);
 assert.deepEqual(f.calls,['db-read:iptv_customers','db-read:ks_live_billing_bindings','xui:user_info','xui:get_line']);
});
for(const condition of ['renamed','wrongReseller','wrongLine','accountRejected']){
 test('permission denial never bypasses '+condition,async()=>{
  const f=fixture({bindingError:denied,[condition]:true});const r=await f.run();
  assert.equal(r.code,502);assert.equal(r.body.line,undefined);
 });
}
for(const fields of [{bindingError:{code:'08006'}},{bindingMissing:true},{wrongBinding:true}]){
 test('non-permission binding failure remains closed '+JSON.stringify(fields),async()=>{
  const f=fixture(fields);const r=await f.run();
  assert.equal(r.code,409);assert.equal(f.calls.some(c=>c.startsWith('xui:')),false);
 });
}
test('immutable paid binding still supports read-only status of a provider-side rename',async()=>{
 const f=fixture({renamed:true});const r=await f.run();
 assert.equal(r.code,200);assert.equal(r.body.line.identityCheck,'paid-line-binding');assert.equal(r.body.line.credentialsOutOfSync,true);
 assert.equal(r.body.databaseWrites,false);assert.equal(f.calls.includes('xui:user_info'),false);
});
test('legacy customer strict status path unchanged',async()=>{
 const f=fixture({kind:'manual'});const r=await f.run();
 assert.equal(r.code,200);assert.deepEqual(f.calls,['db-read:iptv_customers','xui:user_info','xui:get_line']);
});
