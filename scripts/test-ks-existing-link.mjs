import assert from 'node:assert/strict';
import {createExistingLinkHandler} from '../_server/ks-existing-link-handler.js';
import {existingLinkInput} from '../_shared/ks-existing-link-input.js';

const actor={id:'00000000-0000-4000-8000-000000000001',email:'sample@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z'};
const attemptId='00000000-0000-4000-8000-000000000002';
const input={username:'sample_stream',password:'old7',ownerConfirmed:true};
const request={method:'POST',headers:{origin:'https://www.kristalstream.com','content-type':'application/json',authorization:'Bearer fixture.jwt.signature'},body:input};
const now=Date.parse('2026-12-17T00:00:00Z');
const line={id:'123',username:input.username,passwordVerified:true,trial:false,enabled:true,adminEnabled:true,expiresAt:'2027-01-01T00:00:00Z',connections:1};
let checks=0;
async function check(overrides={},req={},expected='linked',callsExpected=['auth','reserve','verify','complete']){
 const calls=[];
 const deps={
  enabled:()=>true,
  authenticate:async()=>{calls.push('auth');return actor;},
  reserve:async (arg)=>{calls.push('reserve');assert.equal(arg.actor,actor.id);assert(!('password'in arg));assert.match(arg.fingerprint,/^[a-f0-9]{64}$/);return {code:'reserved',attemptId,lineId:line.id};},
  verify:async (id,login)=>{calls.push('verify');assert.equal(id,line.id);assert.equal(login.password,input.password);return line;},
  complete:async arg=>{calls.push('complete');assert(!('password'in arg));assert.equal(arg.lineId,line.id);return {code:'linked'};},
  fail:async arg=>{calls.push('fail');assert(!('password'in arg));},
  now:()=>now,...overrides(calls)
 };
 const result=await createExistingLinkHandler(deps)({...request,...req});
 assert.deepEqual(result.body,{code:expected});
 assert.deepEqual(calls,callsExpected);
 checks++;
}
await check(()=>({}));
await check(()=>({enabled:()=>false}),{},'unavailable',[]);
await check(()=>({}),{method:'GET'},'method_not_allowed',[]);
await check(()=>({}),{headers:{...request.headers,origin:'https://evil.invalid'}},'forbidden',[]);
await check(()=>({}),{headers:{...request.headers,authorization:'Bearer invalid'}},'sign_in_required',[]);
await check(()=>({}),{body:{...input,ownerConfirmed:false}},'not_verified',[]);
await check(c=>({authenticate:async()=>{c.push('auth');return {...actor,email_confirmed_at:null};}}),{},'sign_in_required',['auth']);
await check(c=>({reserve:async()=>{c.push('reserve');return {code:'limited'};}}),{},'try_later',['auth','reserve']);
await check(c=>({reserve:async()=>{c.push('reserve');return {code:'rejected'};}}),{},'not_verified',['auth','reserve']);
for(const patch of [{passwordVerified:false},{trial:true},{id:'456'},{username:'different'},{enabled:false},{adminEnabled:false},{connections:0},{expiresAt:'2026-01-01T00:00:00Z'}]){
 await check(c=>({verify:async()=>{c.push('verify');return {...line,...patch};}}),{},'not_verified',['auth','reserve','verify','fail']);
}
await check(c=>({verify:async()=>{c.push('verify');throw Object.assign(Error('fixture'),{code:'KS_EXISTING_LOGIN_REJECTED'});}}),{},'not_verified',['auth','reserve','verify','fail']);
await check(c=>({verify:async()=>{c.push('verify');throw Error('fixture');}}),{},'unavailable',['auth','reserve','verify','fail']);
await check(c=>({complete:async()=>{c.push('complete');return {code:'rejected'};}}),{},'not_verified',['auth','reserve','verify','complete','fail']);
await check(c=>({complete:async()=>{c.push('complete');throw Error('fixture');}}),{},'unavailable',['auth','reserve','verify','complete','fail']);
assert.equal(existingLinkInput({...input,actor:'forged'}),null);
assert.equal(existingLinkInput({...input,password:'x\n'}),null);
assert.deepEqual(existingLinkInput(input),{username:input.username,password:input.password});
console.log('PASS:',checks,'existing-customer automatic link handler checks');

if(process.argv.includes('--handler-only'))process.exit(0);
// Real parser and adapter with fictional provider data and a fake transport only.
const {createExistingLinkProvider,existingLinkEnabled,existingLinkReadEnvironment}=await import('../_server/ks-existing-link-provider.js');
const env={VERCEL_ENV:'production',KS_EXISTING_CUSTOMER_LINK_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'false',KS_LIVE_ROOMBA_API_URL:'https://cdn.rooomba.tv/WDXTMHmN/',KS_LIVE_ROOMBA_API_KEY:'fictional-key',FIXIE_URL:'http://fixture:fixture@sample.usefixie.com'};
let actions=[];
const factory=()=>({dispatch(){},close(){}});
const fixtureLine={id:123,username:'sample_stream',password:'old7',member_id:42,package_id:7,exp_date:1800000000,max_connections:1,bouquet:'[1,2]',is_trial:0,enabled:1,admin_enabled:1};
const fetchImpl=async(url,options)=>{
 assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert(!String(url).includes('old7'));
 const action=url.searchParams.get('action');actions.push(action);
 return new Response(JSON.stringify({status:'STATUS_SUCCESS',data:action==='get_line'?fixtureLine:{id:42,username:'fixture',credits:'0'}}));
};
const provider=createExistingLinkProvider({env,fetchImpl,dispatcherFactory:factory});
const verified=await provider.verify('123',input);
assert.equal(verified.passwordVerified,true);assert.equal(verified.id,'123');assert(!Object.hasOwn(verified,'password'));assert.deepEqual(actions,['get_line','user_info']);
actions=[];await assert.rejects(provider.verify('123',{...input,password:'wrong'}),{code:'KS_EXISTING_LOGIN_REJECTED'});assert.deepEqual(actions,['get_line']);
actions=[];fixtureLine.member_id=43;await assert.rejects(provider.verify('123',input),{code:'KS_EXISTING_LOGIN_REJECTED'});
assert.equal(existingLinkEnabled({...env,VERCEL_ENV:'preview'}),false);
assert.equal(existingLinkEnabled({...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true'}),false);
assert.throws(()=>createExistingLinkProvider({env:{...env,VERCEL_ENV:'preview'},fetchImpl,dispatcherFactory:factory}));
// The automatic paid catalog intentionally requires shared provider writes.
// The existing-link adapter must still refuse an unscoped write-enabled context.
const shared={...env,KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_AUTO_WORKER_DB_PASSWORD:'not-needed-by-linking',CRON_SECRET:'not-needed-by-linking'};
const scoped=existingLinkReadEnvironment(shared);
assert.equal(shared.KS_LIVE_PROVIDER_WRITE_ENABLED,'true');
assert.equal(scoped.KS_LIVE_PROVIDER_WRITE_ENABLED,'false');
assert(Object.isFrozen(scoped));
assert(!Object.hasOwn(scoped,'KS_AUTO_WORKER_DB_PASSWORD'));
assert(!Object.hasOwn(scoped,'CRON_SECRET'));
assert.equal(existingLinkEnabled(shared),false);
assert.throws(()=>createExistingLinkProvider({env:shared,fetchImpl,dispatcherFactory:factory}));
assert.equal(existingLinkEnabled(scoped),true);
for(const patch of [{VERCEL_ENV:'preview'},{KS_EXISTING_CUSTOMER_LINK_ENABLED:'false'},{KS_LIVE_PROVIDER_READ_ENABLED:'false'},{KS_LIVE_PROVIDER_WRITE_ENABLED:undefined}]){
 assert.equal(existingLinkEnabled(existingLinkReadEnvironment({...shared,...patch})),false);
}
fixtureLine.member_id=42;actions=[];
const isolated=await createExistingLinkProvider({env:scoped,fetchImpl,dispatcherFactory:factory}).verify('123',input);
assert(isolated.passwordVerified);assert.deepEqual(actions,['get_line','user_info']);
assert.equal(shared.KS_LIVE_PROVIDER_WRITE_ENABLED,'true');
console.log('PASS: fictional provider transport, password comparison, reseller identity, and read-only gating');
console.log('PASS: isolated linking read context coexists with paid writes; GET-only transport, no worker credentials, no shared environment changes');
