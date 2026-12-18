import assert from 'node:assert/strict';
import {createCustomerStatusHandler} from '../_server/ks-roomba-customer-status.js';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const customerId=id(1),owner=id(2),attempt=id(3),actor=id(4);
const env={VERCEL_ENV:'production',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'false',VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture-anon',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',ROOMBA_PREVIEW_SECRET:'fixture-preview'};
const customer={id:customerId,external_id:123,username:'original_user',source:'roomba_live_paid'};
const binding={customer_id:customerId,user_id:owner,attempt_id:attempt,checkout_session_id:'cs_live_fixture',payment_intent_id:'pi_fixture'};
const provisioning={...binding,provider_line_id:'123',reseller_id:'12',state:'credentials_ready'};
const portal={customer_id:customerId,user_id:owner,external_id:123};
const line={id:'123',username:'renamed_user',resellerId:'12',expiresAt:'2027-01-18T14:22:04Z',connections:1,trial:false,enabled:true,adminEnabled:true,password:'fixture-never-return'};
async function request(overrides={}){
 const calls=[],tables=[];
 const rows={iptv_customers:{...customer,...overrides.customer},ks_live_billing_bindings:{...binding,...overrides.binding},ks_live_provisioning_attempts:{...provisioning,...overrides.provisioning},ks_crm_portal_links:{...portal,...overrides.portal}};
 const route=createCustomerStatusHandler({productionReadOnly:true,comparePackage:overrides.comparePackage===true,env,now:()=>Date.parse('2026-12-18T15:00:00Z'),
 createClient(url,key,options){
  assert.equal(url,env.VITE_SUPABASE_URL);
  const admin=key===env.VITE_SUPABASE_ANON_KEY;
  assert.ok(admin||key===env.SUPABASE_SERVICE_ROLE_KEY);
  return {auth:{async getUser(token){assert.ok(admin);assert.equal(token,'fixture-token');return {data:{user:{id:actor,email:overrides.email??'djudge47@gmail.com',email_confirmed_at:'2026-01-01T00:00:00Z'}},error:null};}},
   from(table){assert.equal(admin,table==='iptv_customers');assert.ok(rows[table]);tables.push(table);
    return {select(columns){assert.ok(!/password|encrypted|\*/i.test(columns));return this;},eq(field,value){assert.equal(value,table==='ks_live_provisioning_attempts'?attempt:customerId);assert.equal(field,table==='ks_live_provisioning_attempts'?'attempt_id':table==='iptv_customers'?'id':'customer_id');return this;},async maybeSingle(){return{data:rows[table],error:null};}};}};
 },
 readFactory:action=>async(req,res)=>{
  assert.equal(req.method,'GET');calls.push(action.readAction);
  if(action.readAction==='user_info'&&overrides.timeout!==false)return res.status(502).json({reason:'TIMEOUT'});
  if(action.readAction==='user_info')return res.status(200).json({transport:'fixie',mode:'read-only',databaseWrites:false,status:'connected',account:{id:'12'}});
  assert.equal(action.readAction,'get_line');assert.equal(action.lineId,'123');
  return res.status(200).json({transport:'fixie',mode:'read-only',databaseWrites:false,status:'line_ready',line:{...line,...overrides.line}});
 }});
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await route({method:overrides.method??'GET',query:{customerId},headers:{authorization:'Bearer fixture-token'}},res);
 assert.ok(!JSON.stringify(res.body).includes('fixture-never-return'));return {res,calls,tables};
}
{
 const {res,calls,tables}=await request();assert.equal(res.code,200);assert.deepEqual(calls,['get_line']);assert.equal(tables.length,4);
 assert.equal(res.body.line.identityCheck,'paid-line-binding');assert.equal(res.body.line.savedUsername,'original_user');assert.equal(res.body.line.credentialsOutOfSync,true);assert.equal(res.body.line.username,'renamed_user');assert.equal(res.body.line.access,'within_service_period');assert.equal(res.body.databaseWrites,false);
}
for(const line of [{id:'124'},{resellerId:'13'},{username:'invalid username'},{enabled:'yes'}]){
 const {res}=await request({line});assert.equal(res.code,502);
}
for(const overrides of [{portal:{user_id:id(6)}},{binding:{attempt_id:id(7)}},{provisioning:{provider_line_id:'124'}},{provisioning:{state:'provisioning'}},{portal:{external_id:124}}]){
 const {res,calls}=await request(overrides);assert.equal(res.code,409);assert.equal(calls.length,0);
}
{
 const {res,calls}=await request({line:{username:'original_user'}});assert.equal(res.code,200);assert.equal(res.body.line.credentialsOutOfSync,false);assert.deepEqual(calls,['get_line']);
}
for(const overrides of [{email:'other@example.invalid'},{method:'POST'}]){
 const {res,calls,tables}=await request(overrides);assert.equal(res.code,overrides.method?405:403);assert.equal(calls.length,0);assert.equal(tables.length,0);
}
for(const overrides of [{customer:{source:'panel_screenshot_import'}},{comparePackage:true}]){
 const timed=await request(overrides);assert.equal(timed.res.code,502);assert.deepEqual(timed.calls,['user_info']);assert.deepEqual(timed.tables,['iptv_customers']);
 const renamed=await request({...overrides,timeout:false});assert.equal(renamed.res.code,502);assert.deepEqual(renamed.calls,['user_info','get_line']);
}
console.log('PASS: paid identity status, rename, authorization, failure-safe binding, legacy comparison, no writes or credentials');
