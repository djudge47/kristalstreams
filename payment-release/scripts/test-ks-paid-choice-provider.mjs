import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPaidChoiceProviderRehearsal} from '../_server/ks-paid-choice-provider-rehearsal.js';
import {buildPaidCreationForm,buildPaidChoiceCreationForm} from '../../_server/ks-paid-create-form.js';
import {generateStreamingLogin} from '../_server/ks-live-login-envelope.js';
const env={KS_PAID_CHOICE_REHEARSAL:'fixture-only'};
const login={username:'FixtureUser8',password:'FixturePass123'};
const r={packageId:'11',packageMonths:1,connections:1,bouquetIds:[13,14]};
const pkg={id:'11',duration:{unit:'months',count:1},maxConnections:1,bouquetIds:[13,14]};
const data=(credentials=login)=>({id:'987',username:credentials.username,password:credentials.password,is_trial:0,max_connections:1,member_id:123,package_id:11,bouquet:'[13,14]',exp_date:1702592000,enabled:1,admin_enabled:1});
const response=(raw=data())=>new Response(JSON.stringify({status:'STATUS_SUCCESS',data:raw}));
function fixture(mode='custom',credentials=login,reply=()=>response(data(credentials))){
 const calls=[];
 const p=createPaidChoiceProviderRehearsal({env,mode,account:async()=>({id:'123',credits:2}),transport:async request=>{calls.push(request);return reply(request);}});
 return {p,calls};
}
test('real form and real streaming decoder preserve exact selected case and password without returning it',async()=>{const {p,calls}=fixture();const created=await p.create(r,login);assert.deepEqual([...calls[0].body.entries()],[['trial','0'],['username',login.username],['password',login.password],['package','11'],['package_duration','1 months'],['max_connections','1'],['bouquets_selected[]','13'],['bouquets_selected[]','14']]);assert.equal(created.username,login.username);assert.equal(created.passwordVerified,true);assert.equal(Object.hasOwn(created,'password'),false);assert.deepEqual(await p.line(created.id,login),created);assert.deepEqual(calls[1],{action:'get_line',method:'GET',id:'987'});await assert.rejects(()=>p.create(r,login));assert.equal(calls.length,2);});
test('generated paid mode preserves legacy form policy while custom is opt-in',async()=>{const g=generateStreamingLogin();const {p}=fixture('generated',g);assert.equal((await p.create(r,g)).username,g.username);assert.throws(()=>buildPaidCreationForm(pkg,login));assert.deepEqual([...buildPaidCreationForm(pkg,g)],[...buildPaidChoiceCreationForm(pkg,g,'generated')]);assert.throws(()=>buildPaidChoiceCreationForm(pkg,login,'generated'));assert.throws(()=>buildPaidChoiceCreationForm(pkg,g,'custom'));});
for(const [name,reply] of [['duplicate username',()=>new Response(JSON.stringify({status:'STATUS_EXISTS_USERNAME'}))],['timeout',()=>{throw Error('fixture timeout');}],['HTTP error',()=>new Response('',{status:503})],['case mismatch',()=>response({...data(),username:login.username.toLowerCase()})],['password mismatch',()=>response({...data(),password:'DifferentPass123'})],['missing password',()=>{const raw=data();delete raw.password;return response(raw);}],['malformed JSON',()=>new Response('{')]])test(name+' blocks retry and never reads an existing username',async()=>{const {p,calls}=fixture('custom',login,reply);await assert.rejects(()=>p.create(r,login),/paid_choice_provider_uncertain/);await assert.rejects(()=>p.create(r,login));assert.equal(calls.length,1);assert.equal(calls[0].action,'create_line');});
test('line re-read rejects different provider ID',async()=>{const {p,calls}=fixture('custom',login,req=>response({...data(),id:req.action==='get_line'?'988':'987'}));const created=await p.create(r,login);await assert.rejects(()=>p.line(created.id,login),/paid_choice_provider_uncertain/);assert.equal(calls.length,2);});
test('provider rehearsal fails closed absent explicit fixture gate',()=>{assert.throws(()=>createPaidChoiceProviderRehearsal({env:{},mode:'custom',account:async()=>{},transport:async()=>{}}));assert.throws(()=>createPaidChoiceProviderRehearsal({env:{...env,KS_PAID_CHOICE_ENABLED:'true'},mode:'custom',account:async()=>{},transport:async()=>{}}));});
