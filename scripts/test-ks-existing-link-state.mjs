import test from 'node:test';
import assert from 'node:assert/strict';
import {readExistingLinkState,existingLinkDestination,connectAnotherSubscription} from '../_shared/ks-existing-link-state.js';
import {existingLinkInput} from '../_shared/ks-existing-link-input.js';

const accountId='00000000-0000-4000-8000-000000000001';
const otherId='00000000-0000-4000-8000-000000000002';
const customerId='00000000-0000-4000-8000-000000000003';
const checkedAt='2026-12-18T00:00:00Z';
const service={customerId,username:'fixture_stream',name:null,packageName:'Fixture',connections:1,
 expiresAt:'2027-01-01T00:00:00Z',savedStatus:'active',legacyPaid:true,updatedAt:checkedAt};
const payload=(services=[],id=accountId)=>({accountId:id,checkedAt,services,payments:[],nextCursor:null});
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status});
function fixture(response,overrides={}){
 const controller=new AbortController();let reads=0;
 const check=()=>readExistingLinkState({accountId,signal:controller.signal,
  getSession:async()=>({data:{session:{user:{id:accountId},access_token:'fixture-token'}},error:null}),
  readService:async(token,signal)=>{reads++;assert.equal(token,'fixture-token');assert.equal(signal,controller.signal);return response;},...overrides});
 return {check,controller,reads:()=>reads};
}
test('verified linked customer proceeds straight to the dashboard',async()=>{
 const f=fixture(reply(payload([service])));const state=await f.check();
 assert.equal(state,'linked');assert.equal(existingLinkDestination(state),'/dashboard');assert.equal(f.reads(),1);
});
test('expired saved services remain linked and must not require credentials again',async()=>{
 const f=fixture(reply(payload([{...service,expiresAt:'2025-01-01T00:00:00Z',savedStatus:'expired'}])));
 assert.equal(await f.check(),'linked');
});
test('verified empty service list keeps first-time automatic linking',async()=>{
 const state=await fixture(reply(payload())).check();assert.equal(state,'unlinked');
 assert.equal(existingLinkDestination(state),'/existing-customers/connect');
});
test('an explicit additional subscription request preserves the verified linking form',()=>{
 assert.equal(existingLinkDestination('linked','?additional=1'),'/existing-customers/connect?additional=1');
 for(const search of ['?additional=0','?additional=1&next=https://evil.invalid','?additional=1&additional=1','?next=/admin']){
  assert.equal(connectAnotherSubscription(search),false);assert.equal(existingLinkDestination('linked',search),'/dashboard');
 }
});
test('sign-in session for another customer never triggers a service read',async()=>{
 const f=fixture(reply(payload([service])),{getSession:async()=>({data:{session:{user:{id:otherId},access_token:'fixture-token'}},error:null})});
 assert.equal(await f.check(),'unavailable');assert.equal(f.reads(),0);
});
test('mismatched service-response identity is not accepted as a link',async()=>{
 const f=fixture(reply(payload([service],otherId)));assert.equal(await f.check(),'unavailable');
});
test('an invalid service row is not accepted as a link',async()=>{
 const f=fixture(reply(payload([{...service,customerId:'bad'}])));assert.equal(await f.check(),'unavailable');
});
for(const status of [401,403,404,429,500,503])test(`HTTP ${status} does not imply unlinked`,async()=>{
 const f=fixture(reply({},status));assert.equal(await f.check(),'unavailable');assert.equal(existingLinkDestination('unavailable'),'/dashboard');
});
test('network failure does not force a new linking form',async()=>{
 const f=fixture(null,{readService:async()=>{throw Error('fixture network error');}});
 assert.equal(await f.check(),'unavailable');
});
test('cancelled check sends no service request',async()=>{
 const f=fixture(reply(payload([service])));f.controller.abort();assert.equal(await f.check(),'unavailable');assert.equal(f.reads(),0);
});
test('website email cannot masquerade as a streaming username',()=>{
 assert.equal(existingLinkInput({username:'fixture@example.invalid',password:'fixture',ownerConfirmed:true}),null);
 assert.deepEqual(existingLinkInput({username:'fixture_stream',password:'fixture',ownerConfirmed:true}),{username:'fixture_stream',password:'fixture'});
});
