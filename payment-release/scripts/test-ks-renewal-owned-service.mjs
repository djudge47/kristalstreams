import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwnedRenewalServiceResolver } from '../_server/ks-renewal-owned-service.js';
import { createRenewalAdmissionRouteCandidate } from '../_server/ks-renewal-admission-route-candidate.js';

const owner='a0000000-0000-4000-8000-000000000001', customer='a0000000-0000-4000-8000-000000000002',
  other='a0000000-0000-4000-8000-000000000003';
const stamp=Date.parse('2026-12-22T08:00:00Z'), checked=new Date(stamp).toISOString(), expiry='2027-01-22T08:00:00Z';
function fixture(){
 const user={id:owner,email:'Fictional@Example.Invalid',email_confirmed_at:'2026-01-01T00:00:00Z',is_anonymous:false};
 const link={user_id:owner,customer_id:customer,external_id:123,email_at_link:'fictional@example.invalid',confirmed_at_link:user.email_confirmed_at};
 const crm={id:customer,external_id:123,username:'fictional_customer',trial:false,source:'legacy',payment_status:'paid',
  package_name:'1 month + 1 connection',connections_allowed:1,monthly_price:20,expiration_at:expiry,iptv_password:'fictional-secret-never-returned'};
 const service={customerId:customer,username:crm.username,connections:1,expiresAt:expiry};
 const state={entries:[service],checkedAt:checked,accountId:owner,reads:0,queries:[],changeSecond:false,fail:false};
 const admin={supabaseUrl:'https://jvmaliylbifeboxavrox.supabase.co',async rpc(name,args){
  assert.equal(name,'ks_checkout_services_snapshot');assert.deepEqual(args,{p_user:owner,p_email:'fictional@example.invalid',p_after:owner});
  state.reads++;
  if(state.fail)return {error:true};
  return {data:{accountId:state.accountId,checkedAt:state.checkedAt,services:state.changeSecond&&state.reads===2?[]:state.entries}};
 },from(table){
  const q={table,columns:null,filters:[]};state.queries.push(q);
  return {select(cols){q.columns=cols;return this},eq(col,val){q.filters.push([col,val]);return this},async maybeSingle(){return {data:table==='ks_crm_portal_links'?link:crm}}};
 }};
 const resolve=()=>createOwnedRenewalServiceResolver({admin,user,now:()=>stamp})({userId:owner,customerId:customer});
 return {resolve,admin,user,link,crm,service,state};
}
test('exact linked service resolved using predecessor cursor, scoped filters and restricted projection',async()=>{
 const f=fixture();const v=await f.resolve();
 assert.equal(v.customer.id,customer);assert.equal(v.customer.external_id,123);assert.equal(v.approved,true);
 assert.equal(v.customer.iptv_password,undefined);assert.equal(f.state.reads,2);
 assert.deepEqual(f.state.queries.map(q=>q.filters),[[['user_id',owner],['customer_id',customer]],[['id',customer],['external_id',123]]]);
 assert.ok(f.state.queries.every(q=>!q.columns.includes('password')&&!q.columns.includes('*')));
});
for(const [name,change] of [
 ['foreign account reply',f=>f.state.accountId=other],
 ['foreign service only',f=>f.state.entries=[{...f.service,customerId:other}]],
 ['duplicate target',f=>f.state.entries=[f.service,f.service]],
 ['stale snapshot',f=>f.state.checkedAt=new Date(stamp-30000).toISOString()],
 ['revoked link after CRM read',f=>f.state.changeSecond=true],
 ['link belongs to someone else',f=>f.link.user_id=other],
 ['link email changed',f=>f.link.email_at_link='other@example.invalid'],
 ['provider ID changed',f=>f.crm.external_id=456],
 ['trial service',f=>f.crm.trial=true],
 ['preview service',f=>f.crm.source='roomba_preview_trial'],
 ['preview payment',f=>f.crm.payment_status='preview_test'],
 ['CRM expiry mismatch',f=>f.crm.expiration_at='2027-02-22T08:00:00Z'],
 ['database outage',f=>f.state.fail=true],
 ['wrong project',f=>f.admin.supabaseUrl='https://other.example.invalid'],
 ['unconfirmed user',f=>delete f.user.email_confirmed_at],
]){
 test(name+' fails closed',async()=>{const f=fixture();change(f);await assert.rejects(async()=>f.resolve());});
}
test('route missing readiness dependency never authenticates or reads a service',async()=>{
 const f=fixture();const env={VERCEL_ENV:'production',KS_RENEWAL_RECEIPT_HANDOFF_ENABLED:'true',KS_LIVE_RECEIPT_WEBHOOK_ENABLED:'true',
  KS_LIVE_RECEIPT_ONLY_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_RENEWAL_CHECKOUT_ENABLED:'true',
  KS_CHECKOUT_INTENT_ENABLED:'true',KS_LIVE_CUSTOMER_ADMISSION_ENABLED:'true',KS_LIVE_CHECKOUT_ROUTE_ENABLED:'true',KS_LIVE_RUNTIME_ENABLED:'true'};
 const route=createRenewalAdmissionRouteCandidate({env,admin:f.admin,auth:{auth:{getUser:()=>assert.fail('auth called')}},readProviderSnapshot:()=>assert.fail('provider called')});
 await assert.rejects(()=>route({}),{status:503});assert.equal(f.state.reads,0);
});
