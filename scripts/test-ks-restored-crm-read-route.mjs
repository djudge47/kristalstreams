import assert from 'node:assert/strict';
import {createRestoredCrmReadRoute} from '../_server/ks-restored-crm-read-route.js';
import {createRoombaPreviewHandler} from '../_server/ks-roomba-preview.js';
const env={VERCEL_ENV:'production',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'false',VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture-anon',KS_LIVE_ROOMBA_API_URL:'https://cdn.rooomba.tv/WDXTMHmN/',KS_LIVE_ROOMBA_API_KEY:'fixture-key',FIXIE_URL:'http://test:fixture-password@fixture.usefixie.com:80'};
const customerId='11111111-1111-4111-8111-111111111111',customer={id:customerId,external_id:1001,username:'fixture_user'};
let calls=0,reads=0,wrongIdentity=false;
const createClient=(url,key,options)=>{
 assert.equal(url,env.VITE_SUPABASE_URL);assert.equal(key,'fixture-anon');
 const authorization=options.global.headers.Authorization;
 return {auth:{getUser:async token=>({data:{user:{id:customerId,email:token==='admin'?'djudge47@gmail.com':'customer@example.invalid',email_confirmed_at:'2026-01-01',is_anonymous:false}},error:null})},from(table){assert.equal(authorization,'Bearer admin');assert.equal(table,'iptv_customers');reads++;return {select(fields){assert.equal(fields,'id,external_id,username');return {eq(col,value){assert.equal(col,'id');assert.equal(value,customerId);return {maybeSingle:async()=>({data:customer,error:null})}}}}}}};
};
const readFactory=({readAction,lineId})=>async(req,res)=>{
 assert.equal(req.method,'GET');calls++;
 if(readAction==='user_info')return res.status(200).json({status:'connected',transport:'fixie',mode:'read-only',databaseWrites:false,account:{id:'123'}});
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
for(const view of ['customer-renewal','service-sync','renewal-payment','renewal-order-execute','portal-link','renewal-live-execute'])assert.equal((await invoke(route,{q:{view,customerId}})).status,400);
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
const locked=await invoke(createRestoredCrmReadRoute({env:{...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true'},createClient,readFactory}));assert.equal(locked.status,503);
let network=0;
const transportSettings={env:{...env,ROOMBA_PREVIEW_SECRET:'internal-fixture'},fetchImpl:async(url,opts)=>{network++;assert.equal(opts.method,'GET');assert.equal(url.searchParams.get('action'),'user_info');assert.equal(url.searchParams.get('api_key'),'fixture-key');return new Response(JSON.stringify({status:'STATUS_SUCCESS',data:{id:123,username:'reseller',credits:9}}),{headers:{'content-type':'application/json'}})},dispatcherFactory:()=>({dispatch(){}})};
const req={token:'internal-fixture'};
assert.equal((await invoke(createRoombaPreviewHandler(transportSettings),req)).status,404);assert.equal(network,0);
const production=await invoke(createRoombaPreviewHandler({...transportSettings,productionReadOnly:true}),req);assert.equal(production.status,200);assert.equal(production.body.account.id,123);assert.equal(network,1);
assert.equal((await invoke(createRoombaPreviewHandler({...transportSettings,env:{...transportSettings.env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true'},productionReadOnly:true}),req)).status,404);assert.equal(network,1);
console.log('PASS: restored original CRM status route; administrator-only caller RLS, exact read-only views, identity match, no provider writes, no external fixture traffic');
