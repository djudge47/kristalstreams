import assert from 'node:assert/strict';
import {createRestoredCrmReadRoute} from '../_server/ks-restored-crm-read-route.js';
import {createRoombaPreviewHandler} from '../_server/ks-roomba-preview.js';
import {compareBulkLine,runBulkXuiCheck} from '../_shared/ks-crm-bulk-check.js';
const env={VERCEL_ENV:'production',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'false',VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture-anon',KS_LIVE_ROOMBA_API_URL:'https://cdn.rooomba.tv/WDXTMHmN/',KS_LIVE_ROOMBA_API_KEY:'fixture-key',FIXIE_URL:'http://test:fixture-password@fixture.usefixie.com:80'};
const customerId='11111111-1111-4111-8111-111111111111',customer={id:customerId,external_id:1001,username:'fixture_user',source:'panel_screenshot_import'};
let calls=0,reads=0,wrongIdentity=false;
const createClient=(url,key,options)=>{
 assert.equal(url,env.VITE_SUPABASE_URL);assert.equal(key,'fixture-anon');
 const authorization=options.global.headers.Authorization;
 return {auth:{getUser:async token=>({data:{user:{id:customerId,email:['admin','anonymous','unconfirmed'].includes(token)?'djudge47@gmail.com':'customer@example.invalid',email_confirmed_at:'2026-01-01',is_anonymous:false}},error:null})},from(table){assert.equal(authorization,'Bearer admin');assert.equal(table,'iptv_customers');reads++;return {select(fields){assert.ok(['id,external_id,username','id,external_id,username,source'].includes(fields));return {eq(col,value){assert.equal(col,'id');assert.equal(value,customerId);return {maybeSingle:async()=>({data:customer,error:null})}}}}}}};
};
const readFactory=({readAction,lineId})=>async(req,res)=>{
 assert.equal(req.method,'GET');calls++;
 if(readAction==='user_info')return res.status(200).json({status:'connected',transport:'fixie',mode:'read-only',databaseWrites:false,account:{id:'123'}});
 if(readAction==='packages')return res.status(200).json({status:'packages_ready',transport:'fixie',mode:'read-only',databaseWrites:false,packages:[{id:'2',name:'Fixture Package',maxConnections:2,paid:{count:1,unit:'months',credits:1},trial:null,bouquets:[1],issues:[]}]});
 assert.equal(readAction,'get_line');assert.equal(lineId,'1001');
 return res.status(200).json({status:'line_ready',transport:'fixie',mode:'read-only',databaseWrites:false,line:{id:lineId,username:wrongIdentity?'wrong_user':customer.username,resellerId:'123',packageId:'2',expiresAt:'2027-01-01T00:00:00Z',connections:2,trial:false,enabled:true,adminEnabled:true,bouquetIds:[1]}});
};
const route=createRestoredCrmReadRoute({env,createClient,readFactory,now:()=>Date.parse('2026-12-06T00:00:00Z')});
const query={view:'customer-status',customerId};
async function invoke(handler,{method='GET',q=query,token='admin'}={}){
 let status,body;const headers={};
 await handler({method,query:q,headers:token?{authorization:'Bearer '+token}:{}},{setHeader(k,v){headers[k]=v},status(n){status=n;return this},json(v){body=v;return this}});
 return {status,body,headers};
}
assert.equal((await invoke(route,{method:'POST'})).status,405);
for(const view of ['customer-renewal','renewal-payment','renewal-order-execute','portal-link','renewal-live-execute'])assert.equal((await invoke(route,{q:{view,customerId}})).status,400);
assert.equal((await invoke(route,{q:{...query,lineId:'999'}})).status,400);
assert.equal((await invoke(route,{token:''})).status,401);
assert.equal((await invoke(route,{token:'customer'})).status,403);
assert.equal(calls,0);assert.equal(reads,0);
const good=await invoke(route);assert.equal(good.status,200);assert.equal(good.body.mode,'read-only');assert.equal(good.body.databaseWrites,false);assert.equal(good.body.line.connectionsAllowed,2);assert.equal(good.body.line.customerId,customerId);assert.equal(good.body.line.access,'within_service_period');
assert.equal(calls,2);assert.equal(reads,1);
assert.equal((await invoke(route,{token:'customer'})).status,403);assert.equal(calls,2);
const cached=await invoke(route);assert.equal(cached.body.cached,true);assert.equal(calls,2);assert.equal(reads,2);
wrongIdentity=true;
const mismatch=await invoke(createRestoredCrmReadRoute({env,createClient,readFactory}));assert.equal(mismatch.status,502);assert.equal(mismatch.body.diagnostic.reason,'identity_mismatch');
wrongIdentity=false;
const automaticEnv=Object.freeze({...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true'});
const automatic=createRestoredCrmReadRoute({env:automaticEnv,createClient,readFactory,now:()=>Date.parse('2026-12-06T00:00:00Z')});
const checkpoint={calls,reads};
assert.equal((await invoke(automatic,{token:''})).status,401);
assert.equal((await invoke(automatic,{token:'customer'})).status,403);
for(const view of ['customer-status','customer-comparison'])assert.equal((await invoke(automatic,{method:'POST',q:{view,customerId}})).status,405);
for(const method of ['GET','POST'])assert.equal((await invoke(automatic,{method,q:{view:'service-sync'}})).status,503);
for(const view of ['customer-renewal','renewal-payment','renewal-order-execute','portal-link','renewal-live-execute'])assert.equal((await invoke(automatic,{q:{view,customerId}})).status,400);
assert.equal((await invoke(automatic,{q:{...query,lineId:'999'}})).status,400);
for(const patch of [{KS_LIVE_PROVIDER_READ_ENABLED:'false'},{KS_LIVE_PROVIDER_READ_ENABLED:undefined},{KS_LIVE_PROVIDER_WRITE_ENABLED:undefined},{KS_LIVE_PROVIDER_WRITE_ENABLED:'invalid'},{VERCEL_ENV:'preview'}]){
 const locked=await invoke(createRestoredCrmReadRoute({env:{...automaticEnv,...patch},createClient,readFactory}));assert.equal(locked.status,503);
}
assert.equal(calls,checkpoint.calls);assert.equal(reads,checkpoint.reads);
const automaticStatus=await invoke(automatic);
assert.equal(automaticStatus.status,200);assert.equal(automaticStatus.body.mode,'read-only');assert.equal(automaticStatus.body.databaseWrites,false);assert.equal(automaticStatus.body.line.customerId,customerId);
const comparison=await invoke(automatic,{q:{view:'customer-comparison',customerId}});
assert.equal(comparison.status,200);assert.equal(comparison.body.line.packageId,'2');assert.equal(comparison.body.line.packageName,'Fixture Package');
const row=compareBulkLine({...customer,package_name:'Fixture Package',connections_allowed:2,expiration_at:'2027-01-01T00:00:00Z',account_status:'active',trial:false},comparison.body,Date.parse('2026-12-06T00:00:00Z'));
assert.equal(row.status,'match');assert.equal(calls,checkpoint.calls+5);assert.equal(reads,checkpoint.reads+2);
assert.equal(automaticEnv.KS_LIVE_PROVIDER_WRITE_ENABLED,'true');

 // Run the actual bulk-check client against 17 fictional saved accounts with
 // a simulated clock; no provider network calls or database writes are possible.
 const fixtureRows=Array.from({length:17},(_,i)=>({id:'22222222-2222-4222-8222-'+String(i+1).padStart(12,'0'),external_id:2000+i,username:'fixture_bulk_'+i,package_name:'Fixture Package',connections_allowed:2,expiration_at:'2027-01-01T00:00:00Z',account_status:'active',trial:false}));
 let clock=Date.parse('2026-12-06T00:00:00Z'),bulkReads=0,bulkCalls=0;
 const bulkRoute=createRestoredCrmReadRoute({env:automaticEnv,now:()=>clock,createClient(url,key,opts){
  assert.equal(key,'fixture-anon');assert.equal(opts.global.headers.Authorization,'Bearer admin');
  return {auth:{getUser:async()=>({data:{user:{id:customerId,email:'djudge47@gmail.com',email_confirmed_at:'2026-01-01'}},error:null})},from(table){
   assert.equal(table,'iptv_customers');bulkReads++;
   return {select(fields){assert.equal(fields,'id,external_id,username');return {eq(column,id){assert.equal(column,'id');return {maybeSingle:async()=>({data:fixtureRows.find(c=>c.id===id),error:null})}}}}};
  }};
 },readFactory:({readAction,lineId})=>async(req,res)=>{
  assert.equal(req.method,'GET');bulkCalls++;
  const shared={transport:'fixie',mode:'read-only',databaseWrites:false};
  if(readAction==='user_info')return res.status(200).json({...shared,status:'connected',account:{id:'123'}});
  if(readAction==='packages')return res.status(200).json({...shared,status:'packages_ready',packages:[{id:'2',name:'Fixture Package',maxConnections:2,paid:{count:1,unit:'months',credits:1},trial:null,bouquets:[1],issues:[]}]});
  assert.equal(readAction,'get_line');const c=fixtureRows.find(row=>String(row.external_id)===lineId);assert.ok(c);
  return res.status(200).json({...shared,status:'line_ready',line:{id:lineId,username:c.username,resellerId:'123',packageId:'2',expiresAt:c.expiration_at,connections:2,trial:false,enabled:true,adminEnabled:true}});
 }});
 const bulk=await runBulkXuiCheck({customers:fixtureRows,getToken:async()=>'admin',now:()=>clock,wait:async ms=>{clock+=ms},fetchImpl:async(url,options)=>{
  assert.equal(options.method,'GET');
  const q=Object.fromEntries(new URL(url,'https://fixture.invalid').searchParams);
  const result=await invoke(bulkRoute,{q,token:'admin'});
  return {status:result.status,ok:result.status===200,json:async()=>result.body};
 }});
 assert.equal(bulk.complete,true);assert.equal(bulk.rows.length,17);assert.ok(bulk.rows.every(row=>row.status==='match'));assert.equal(bulkReads,17);assert.equal(bulkCalls,51);
 console.log('PASS: 17 fictional CRM customers completed the authenticated production bulk comparison; no writes or external provider calls.');

let network=0;
const transportSettings={env:{...env,ROOMBA_PREVIEW_SECRET:'internal-fixture'},fetchImpl:async(url,opts)=>{network++;assert.equal(opts.method,'GET');assert.equal(url.searchParams.get('action'),'user_info');assert.equal(url.searchParams.get('api_key'),'fixture-key');return new Response(JSON.stringify({status:'STATUS_SUCCESS',data:{id:123,username:'reseller',credits:9}}),{headers:{'content-type':'application/json'}})},dispatcherFactory:()=>({dispatch(){}})};
const req={token:'internal-fixture'};
assert.equal((await invoke(createRoombaPreviewHandler(transportSettings),req)).status,404);assert.equal(network,0);
const production=await invoke(createRoombaPreviewHandler({...transportSettings,productionReadOnly:true}),req);assert.equal(production.status,200);assert.equal(production.body.account.id,123);assert.equal(network,1);
assert.equal((await invoke(createRoombaPreviewHandler({...transportSettings,env:{...transportSettings.env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true'},productionReadOnly:true}),req)).status,404);assert.equal(network,1);
console.log('PASS: restored CRM status and bulk comparison in automatic production mode; administrator-only caller RLS, exact read-only views, package response contract, identity match, write/update gates preserved, no external fixture traffic');

 // Production payment history uses the existing CRM route, which is independent
 // of the XUI flags, and validates admin role before the service-only read RPC.
 const {loadAdminWebsitePayments}=await import('../_shared/ks-admin-payment-history.js');
 const {loadCrmPayments}=await import('../_shared/ks-crm-payment-summary.js');
 const {createAdminPaymentHistoryHandler}=await import('../_server/ks-admin-payment-history.js');
 const paymentQuery={view:'admin-website-payments'}, paymentProject='https://jvmaliylbifeboxavrox.supabase.co';
 const paymentEnv={...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true',SUPABASE_SERVICE_ROLE_KEY:'fixture-service'};
 let paymentRpcCalls=0,authCalls=0,rows=[],rpcFailure=false;
 const paymentClientFactory=(url,key,opts)=>{
  assert.equal(url,paymentProject);
  assert.equal(opts.auth.persistSession,false);
  if(key==='fixture-anon')return {auth:{getUser:async token=>{
   authCalls++;
   return {data:{user:token==='invalid'?null:{id:customerId,email:token==='admin'?'djudge47@gmail.com':'customer@example.invalid',email_confirmed_at:token==='unconfirmed'?null:'2026-01-01',is_anonymous:token==='anonymous'}},error:null};
  }}};
  assert.equal(key,'fixture-service');
  return {rpc:async(name,args)=>{
   paymentRpcCalls++;
   assert.equal(name,'ks_admin_website_payment_history');assert.equal(args.p_actor,customerId);
   if(rpcFailure)return {data:null,error:{message:'fixture database unavailable'}};
   const cursor=args.p_before_id===null?0:rows.findIndex(row=>row.id===args.p_before_id)+1;
   if(cursor>0)assert.equal(args.p_before_at,rows[cursor-1].paid_at);
   return {data:{accountId:customerId,checkedAt:'2026-12-06T00:00:00Z',payments:rows.slice(cursor,cursor+201)},error:null};
  }};
 };
 const productionPaymentRoute=createRestoredCrmReadRoute({env:{...paymentEnv,KS_LIVE_PROVIDER_READ_ENABLED:'false'},createClient:paymentClientFactory,readFactory:()=>async()=>{throw Error('Unexpected XUI request');}});
 assert.equal((await invoke(productionPaymentRoute,{q:paymentQuery,token:''})).status,401);
 assert.equal((await invoke(productionPaymentRoute,{q:paymentQuery,token:'invalid'})).status,401);
 for(const token of ['customer','anonymous','unconfirmed'])assert.equal((await invoke(productionPaymentRoute,{q:paymentQuery,token})).status,403);
 assert.equal((await invoke(productionPaymentRoute,{method:'POST',q:paymentQuery})).status,405);
 for(const extra of [{customerId},{beforeAt:'2026-01-01'}, {beforeId:'cs_live_fixture2'}, {beforeAt:'bad-date',beforeId:'cs_live_fixture2'}, {beforeAt:'2026-01-01',beforeId:'cs_test_fixture2'}])assert.equal((await invoke(productionPaymentRoute,{q:{...paymentQuery,...extra}})).status,400);
 assert.equal(paymentRpcCalls,0);
 for(const patch of [{VITE_SUPABASE_URL:'https://wftfxerblhlsxiijtfbo.supabase.co'},{SUPABASE_SERVICE_ROLE_KEY:undefined}]){
  const locked=createRestoredCrmReadRoute({env:{...paymentEnv,...patch},createClient:paymentClientFactory,readFactory:()=>async()=>{throw Error('Unexpected XUI request');}});
  assert.equal((await invoke(locked,{q:paymentQuery})).status,503);
 }
 assert.equal(paymentRpcCalls,0);
 const empty=await invoke(productionPaymentRoute,{q:paymentQuery});
 assert.equal(empty.status,200);assert.deepEqual(empty.body.payments,[]);assert.equal(empty.body.nextCursor,null);
 const browserClient={supabaseUrl:paymentProject,auth:{getSession:async()=>({data:{session:{user:{id:customerId},access_token:'admin'}},error:null})},from(table){
  assert.equal(table,'iptv_payments');return {select(){return this},order(){return this},range:async()=>({data:[],error:null})};
 }};
 const paths=[];
 const fixtureFetch=async(url,opts)=>{
  paths.push(url);assert.equal(new URL(url,'https://fixture.invalid').pathname,'/api/ks-roomba-crm');assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer admin');
  const result=await invoke(productionPaymentRoute,{q:Object.fromEntries(new URL(url,'https://fixture.invalid').searchParams)});
  return {ok:result.status===200,status:result.status,json:async()=>result.body};
 };
 let emptyCombined=await loadCrmPayments(browserClient,{website:true,fetchImpl:fixtureFetch});
 assert.equal(emptyCombined.error,null);assert.deepEqual(emptyCombined.data,[]);
 // Fake receipts only, sorted newest first; exercise cursor pagination without any live transactions.
 rows=Array.from({length:201},(_,i)=>({id:'cs_live_fixture'+String(999-i).padStart(3,'0'),customer_id:customerId,source:'website_checkout',payment_method:'stripe_checkout',payment_status:'recorded',amount_cents:2000,months:1,connections:1,paid_at:'2026-12-01T00:00:00Z',renewal_completed_at:'2026-12-01T00:01:00Z',renewal_expires_at:'2027-01-01T00:01:00Z'}));
 const paginated=await loadAdminWebsitePayments(browserClient,{fetchImpl:fixtureFetch});
 assert.equal(paginated.error,null);assert.equal(paginated.data.length,201);assert.ok(paths.at(-1).includes('beforeId='));
 assert.equal(new Set(paginated.data.map(row=>row.id)).size,201);
 rpcFailure=true;
 assert.equal((await invoke(productionPaymentRoute,{q:paymentQuery})).status,503);
 assert.ok((await loadCrmPayments(browserClient,{website:true,fetchImpl:fixtureFetch})).error);
 rpcFailure=false;
 const previewClient={...browserClient,supabaseUrl:'https://wftfxerblhlsxiijtfbo.supabase.co'};
 const previewResult=await loadAdminWebsitePayments(previewClient,{fetchImpl:async(url,opts)=>{
  assert.equal(new URL(url,'https://fixture.invalid').pathname,'/api/ks-preview-paid-orders');assert.equal(opts.method,'GET');
  return {ok:true,json:async()=>({accountId:customerId,checkedAt:'2026-12-06T00:00:00Z',payments:[]})};
 }});
 assert.equal(previewResult.error,null);
 assert.equal((await invoke(createAdminPaymentHistoryHandler({env:{...paymentEnv,VERCEL_ENV:'preview'},createClient:paymentClientFactory}),{q:paymentQuery})).status,503);
 console.log('PASS: restored production administrator-only payment history through existing CRM route; service-only read RPC, empty results, pagination, denial and preview compatibility; no writes or external traffic.');
