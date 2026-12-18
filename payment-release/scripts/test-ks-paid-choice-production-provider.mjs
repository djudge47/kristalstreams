import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createProductionPaidChoiceProviderExecution,createLiveProviderExecution} from '../_server/ks-live-provider-execution.js';
import {paidChoiceProductionEnabled,paidChoiceAdmissionEnabled,approvedPaidChoiceBouquets,selectPaidChoiceBouquets} from '../_server/ks-paid-choice-production-gates.js';
import {generateStreamingLogin} from '../_server/ks-live-login-envelope.js';
const env={VERCEL_ENV:'production',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_LIVE_WORKER_ENABLED:'true',KS_LIVE_EXECUTION_STORE_ENABLED:'true',KS_LIVE_PROVIDER_READ_ENABLED:'true',KS_LIVE_PROVIDER_WRITE_ENABLED:'true',KS_LIVE_RECEIPT_ONLY_ENABLED:'true',
 KS_PAID_CHOICE_ENABLED:'true',KS_PAID_CHOICE_CHECKOUT_ENABLED:'true',KS_PAID_CHOICE_PROVIDER_VERIFIED:'true',KS_PAID_CHOICE_APPROVED_BOUQUETS:'{"USA Channels":13,"Movies English":14,"Series English":15}',KS_LIVE_ROOMBA_API_URL:'https://cdn.rooomba.tv/WDXTMHmN/',KS_LIVE_ROOMBA_API_KEY:'fixture-no-network',FIXIE_URL:'http://fixture:fixture@fixture.usefixie.com:80'};
const r={packageId:'11',packageMonths:1,connections:1,bouquetIds:[13,14,15]},login={username:'FixtureUser8',password:'FixturePass123'};
const data=(credentials=login)=>({id:'987',username:credentials.username,password:credentials.password,is_trial:0,max_connections:1,member_id:123,package_id:11,bouquet:'[13,14,15]',exp_date:1702592000,enabled:1,admin_enabled:1});
const response=(raw=data())=>new Response(JSON.stringify({status:'STATUS_SUCCESS',data:raw}));
function fixture({credentials=login,reply=()=>response(data(credentials)),factory=createProductionPaidChoiceProviderExecution,patch={}}={}){
 const calls=[];const p=factory({env:{...env,...patch},dispatcherFactory:()=>({dispatch(){throw Error('unexpected network');},async close(){}}),fetchImpl:async(url,opts)=>{calls.push({action:url.searchParams.get('action'),id:url.searchParams.get('id'),method:opts.method,body:opts.body});return reply(calls.at(-1));}});
 return {p,calls};
}
test('all three approved names map uniquely, and a missing or unverified ID locks new purchases',()=>{
 assert(paidChoiceProductionEnabled(env));assert(paidChoiceAdmissionEnabled(env));assert.deepEqual(selectPaidChoiceBouquets([1,13,14,15,16],env),[13,14,15]);
 assert.throws(()=>selectPaidChoiceBouquets([13,14],env));assert.throws(()=>approvedPaidChoiceBouquets({...env,KS_PAID_CHOICE_APPROVED_BOUQUETS:'{"USA Channels":13,"Movies English":13,"Series English":15}'}));
 for(const patch of [{KS_PAID_CHOICE_ENABLED:'false'},{KS_PAID_CHOICE_CHECKOUT_ENABLED:'false'},{KS_PAID_CHOICE_PROVIDER_VERIFIED:'false'},{KS_PAID_CHOICE_REHEARSAL:'fixture-only'},{VERCEL_ENV:'preview'}])assert(!paidChoiceAdmissionEnabled({...env,...patch}));
 assert(paidChoiceProductionEnabled({...env,KS_PAID_CHOICE_CHECKOUT_ENABLED:'false'}));
});
test('actual production transport creates only the approved bouquets and verifies custom credentials by ID',async()=>{
 const {p,calls}=fixture();const result=await p.create(r,login,'custom');assert.equal(result.username,login.username);assert.equal(result.passwordVerified,true);assert(!Object.hasOwn(result,'password'));
 assert.deepEqual(calls[0].body.getAll('bouquets_selected[]'),['13','14','15']);assert.equal(calls[0].body.get('username'),login.username);assert.equal(calls[0].body.get('password'),login.password);
 assert.deepEqual(await p.line(result.id,login,'custom'),result);assert.equal(calls[1].action,'get_line');assert.equal(calls[1].id,'987');assert.equal(calls[1].method,'GET');
 await assert.rejects(()=>p.create(r,login,'custom'));assert.equal(calls.length,2);
});
test('legacy provider remains strict and generated v2 is handled without custom mode',async()=>{
 const a=fixture({factory:createLiveProviderExecution});await assert.rejects(()=>a.p.create(r,login));assert.equal(a.calls.length,0);
 const g=generateStreamingLogin(),b=fixture({credentials:g});assert.equal((await b.p.create(r,g,'generated')).username,g.username);assert.equal((await b.p.line('987',g,'generated')).passwordVerified,true);
});
test('wrong bouquet list is rejected before dispatch; generated/custom are not interchangeable',async()=>{
 const {p,calls}=fixture();await assert.rejects(()=>p.create({...r,bouquetIds:[13,14,15,16]},login,'custom'));await assert.rejects(()=>p.create(r,login,'generated'));assert.equal(calls.length,0);
});
for(const [label,reply] of [['duplicate',()=>new Response(JSON.stringify({status:'STATUS_EXISTS_USERNAME'}))],['timeout',()=>{throw Error('fixture timeout');}],['password mismatch',()=>response({...data(),password:'DifferentPass123'})]]){
 test(label+' is uncertain and never retried by real transport',async()=>{const {p,calls}=fixture({reply});await assert.rejects(()=>p.create(r,login,'custom'),/provider_response_uncertain/);await assert.rejects(()=>p.create(r,login,'custom'));assert.equal(calls.length,1);assert.equal(calls[0].action,'create_line');});
}
