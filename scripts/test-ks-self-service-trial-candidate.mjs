import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {createSelfServiceTrialCandidate} from '../payment-release/_server/ks-self-service-trial-candidate.js';
const t=Date.parse('2026-12-16T12:00:00Z'),hour=3600000;
const token='fixture-token';
function fixture(){
 const c={auth:0,snapshot:0,claim:0,create:0,line:0,verified:0,complete:0,mail:0,uncertain:0};
 const env={VERCEL_ENV:'preview',KS_SELF_SERVICE_TRIAL_MODE:'fixture'};
 const user={id:randomUUID(),email:'test@example.invalid',email_confirmed_at:new Date(t-1000).toISOString(),is_anonymous:false};
 const x={now:t,paid:false,legacy:false,paidLock:false,limit:false,account:{id:'123',credits:'7.250000'},packages:[{id:'1',issues:[],maxConnections:1,trial:{count:36,unit:'hours',credits:0},bouquets:[1,5,9]}],linePatch:{},claimLost:false,createLost:false,verifyLost:false,completeFail:false,completeLost:false,readFail:false,lockFail:false,saveFail:false,stale:false,authFail:false};
 const rows=new Map(),emails=new Map();let lock=null,actualLine=null,actualLogin=null;
 const auth={async getUser(accessToken){c.auth++;if(accessToken!==token||x.authFail)throw Error('unauthenticated');return {...user};}};
 const lookup=i=>rows.get(i.ownerId);
 const matches=(a,i)=>a?.ownerId===i.ownerId&&a.emailHash===i.emailHash;
 const store={
  async inspect(i){const a=lookup(i);if(a)return {state:'existing',attempt:structuredClone(a)};return {state:x.paid||x.legacy||emails.has(i.emailHash)?'ineligible':'eligible'};},
  async claim(a){c.claim++;if(x.paid||x.legacy||x.paidLock||x.limit||lock||rows.has(a.ownerId)||emails.has(a.emailHash))return false;rows.set(a.ownerId,{...structuredClone(a),state:'dispatching'});emails.set(a.emailHash,a.ownerId);lock=a.attemptId;if(x.claimLost)throw Error('lost');return true;},
  async checkDispatch(attempt,i){const a=lookup(i);return !x.paid&&!x.paidLock&&!x.lockFail&&matches(a,i)&&a.attemptId===attempt&&a.state==='dispatching'&&lock===attempt;},
  async markVerified(attempt,i,v){c.verified++;const a=lookup(i);if(!matches(a,i)||a.attemptId!==attempt||a.state!=='dispatching'||lock!==attempt)return false;if(x.saveFail)throw Error('failed');Object.assign(a,v,{state:'provider_verified'});if(x.verifyLost)throw Error('lost');return true;},
  async markUncertain(attempt,i){c.uncertain++;const a=lookup(i);if(matches(a,i)&&a.attemptId===attempt&&a.state==='dispatching')a.state='reconciliation_required';},
  async complete(attempt,i,v){const a=lookup(i);if(!matches(a,i)||a.attemptId!==attempt||a.state!=='provider_verified'||lock!==attempt||x.paid||x.completeFail||a.lineId!==v.lineId||a.expiresAt!==v.expiresAt)return false;c.complete++;c.mail++;a.state='credentials_ready';lock=null;if(x.completeLost)throw Error('lost');return true;},
 };
 const provider={
  async snapshot(){c.snapshot++;return {account:{...x.account},packages:structuredClone(x.packages),checkedAt:x.stale?x.now-31000:x.now};},
  async create(r,login){c.create++;assert.equal(r.creditCostUnits,'0');assert.equal(r.connections,1);assert.equal(r.hours,36);assert.equal(r.packageId,'1');actualLogin={...login};actualLine={id:'987',username:login.username,passwordVerified:true,resellerId:r.resellerId,packageId:'1',connections:1,trial:true,enabled:true,adminEnabled:true,bouquetIds:r.bouquetIds,expiresAt:new Date(x.now+36*hour).toISOString(),...x.linePatch};if(x.createLost)throw Error('timeout');return {...actualLine};},
  async line(id,login){c.line++;if(x.readFail)throw Error('unreadable');assert.deepEqual(login,actualLogin);assert.equal(id,actualLine.id);return {...actualLine};},
  async account(){return {...x.account};},
 };
 const deps={env,auth,store,provider,emailKey:Buffer.alloc(32,1),loginKey:Buffer.alloc(32,2),expectedResellerId:'123',now:()=>x.now};
 const start=(input={accessToken:token})=>createSelfServiceTrialCandidate(deps)(input);
 return {x,c,env,user,store,provider,deps,rows,start,get lock(){return lock;},get login(){return actualLogin;}};
}
const check=async(f,s)=>assert.equal((await f.start()).state,s);
test('production locked regardless of mode; zero dependency calls',async()=>{const f=fixture();f.env.VERCEL_ENV='production';await check(f,'locked');assert.equal(Object.values(f.c).reduce((a,b)=>a+b,0),0);});
test('preview flag required',async()=>{const f=fixture();delete f.env.KS_SELF_SERVICE_TRIAL_MODE;await check(f,'locked');assert.equal(f.c.auth,0);});
test('separate key domains required',async()=>{const f=fixture();f.deps.loginKey=f.deps.emailKey;await check(f,'locked');assert.equal(f.c.auth,0);});
test('missing token',async()=>{const f=fixture();assert.equal((await f.start({})).state,'sign_in_required');assert.equal(f.c.auth,0);});
test('unconfirmed email',async()=>{const f=fixture();delete f.user.email_confirmed_at;await check(f,'verified_email_required');assert.equal(f.c.create,0);});
test('anonymous rejected',async()=>{const f=fixture();f.user.is_anonymous=true;await check(f,'verified_email_required');assert.equal(f.c.create,0);});
test('invalid server auth never reaches provider',async()=>{const f=fixture();f.x.authFail=true;await check(f,'unavailable');assert.equal(f.c.snapshot,0);});
test('paid customer excluded',async()=>{const f=fixture();f.x.paid=true;await check(f,'not_eligible');assert.equal(f.c.snapshot,0);});
test('legacy trial excluded',async()=>{const f=fixture();f.x.legacy=true;await check(f,'not_eligible');assert.equal(f.c.create,0);});
for(const [name,mutate] of Object.entries({duration:f=>f.x.packages[0].trial.count=24,cost:f=>f.x.packages[0].trial.credits=1,connection:f=>f.x.packages[0].maxConnections=2,reseller:f=>f.x.account.id='456',missingGroups:f=>f.x.packages[0].bouquets=[],duplicate:f=>f.x.packages.push(f.x.packages[0]),stale:f=>f.x.stale=true}))test('reject altered package '+name,async()=>{const f=fixture();mutate(f);await check(f,'unavailable');assert.equal(f.c.claim,0);assert.equal(f.c.create,0);});
test('success: encrypted login, provider verified, atomic activation/outbox, no secrets in response',async()=>{const f=fixture();const result=await f.start();assert.deepEqual(result,{state:'credentials_ready',expiresAt:new Date(t+36*hour).toISOString(),connections:1});assert.equal(f.c.create,1);assert.equal(f.c.verified,1);assert.equal(f.c.complete,1);assert.equal(f.c.mail,1);assert.equal(f.lock,null);const row=f.rows.get(f.user.id);assert.equal(row.state,'credentials_ready');assert.equal(JSON.stringify(row).includes(f.login.password),false);assert.equal(JSON.stringify(row).includes(f.login.username),false);assert.equal(JSON.stringify(row).includes(f.user.email),false);});
test('repeat click replays without provider or duplicate email',async()=>{const f=fixture();await check(f,'credentials_ready');await check(f,'credentials_ready');assert.equal(f.c.create,1);assert.equal(f.c.mail,1);});
test('expired trial does not restart',async()=>{const f=fixture();await check(f,'credentials_ready');f.x.now+=37*hour;await check(f,'trial_expired');assert.equal(f.c.create,1);});
test('concurrent requests cannot create duplicate lines',async()=>{const f=fixture();const results=await Promise.all(Array.from({length:24},()=>f.start()));assert.equal(results.filter(a=>a.state==='credentials_ready').length,1);assert.equal(f.c.create,1);assert.equal(f.c.complete,1);});
test('same normalized email with new account is rejected',async()=>{const f=fixture();await check(f,'credentials_ready');f.user.id=randomUUID();f.user.email=' TEST@EXAMPLE.INVALID ';await check(f,'not_eligible');assert.equal(f.c.create,1);});
test('changed email cannot replay existing owner credentials',async()=>{const f=fixture();await check(f,'credentials_ready');f.user.email='different@example.invalid';await check(f,'not_eligible');assert.equal(f.c.create,1);});
test('daily cap blocks claim',async()=>{const f=fixture();f.x.limit=true;await check(f,'not_eligible_or_busy');assert.equal(f.c.create,0);});
test('paid dispatch lock blocks trial claim',async()=>{const f=fixture();f.x.paidLock=true;await check(f,'not_eligible_or_busy');assert.equal(f.c.create,0);});
test('lost claim return prevents dispatch and retains lock',async()=>{const f=fixture();f.x.claimLost=true;await check(f,'reconciliation_required');await check(f,'reconciliation_required');assert.equal(f.c.create,0);assert.ok(f.lock);});
test('failed dispatch recheck blocks write',async()=>{const f=fixture();f.x.lockFail=true;await check(f,'reconciliation_required');assert.equal(f.c.create,0);assert.ok(f.lock);});
test('snapshot changed after claim blocks write',async()=>{const f=fixture();const original=f.provider.snapshot;f.provider.snapshot=async()=>{const s=await original();if(f.c.snapshot===2)s.account.credits='6.00';return s;};await check(f,'reconciliation_required');assert.equal(f.c.create,0);});
test('lost create response cannot issue second provider request',async()=>{const f=fixture();f.x.createLost=true;await check(f,'reconciliation_required');await check(f,'reconciliation_required');assert.equal(f.c.create,1);assert.equal(f.c.complete,0);assert.ok(f.lock);});
for(const [name,patch] of Object.entries({wrongPackage:{packageId:'2'},wrongOwner:{resellerId:'456'},wrongExpiry:{expiresAt:new Date(t+24*hour).toISOString()},wrongConnections:{connections:2},paid:{trial:false},disabled:{enabled:false},wrongBouquets:{bouquetIds:[1,2]},badPassword:{passwordVerified:false}}))test('reject incorrect provider response '+name,async()=>{const f=fixture();f.x.linePatch=patch;await check(f,'reconciliation_required');assert.equal(f.c.create,1);assert.equal(f.c.complete,0);assert.ok(f.lock);});
test('readback failure does not activate',async()=>{const f=fixture();f.x.readFail=true;await check(f,'reconciliation_required');assert.equal(f.c.complete,0);});
test('provider credit discrepancy does not activate',async()=>{const f=fixture();const create=f.provider.create;f.provider.create=async(...a)=>{const v=await create(...a);f.x.account.credits='6.25';return v;};await check(f,'reconciliation_required');assert.equal(f.c.complete,0);});
test('verification save failure does not activate or retry',async()=>{const f=fixture();f.x.saveFail=true;await check(f,'reconciliation_required');await check(f,'reconciliation_required');assert.equal(f.c.create,1);assert.equal(f.c.complete,0);});
test('lost verified acknowledgment allows only verified completion retry',async()=>{const f=fixture();f.x.verifyLost=true;await check(f,'reconciliation_required');await check(f,'credentials_ready');assert.equal(f.c.create,1);assert.equal(f.c.complete,1);});
test('completion failure safely retries local commit only',async()=>{const f=fixture();f.x.completeFail=true;await check(f,'completion_pending');assert.equal(f.c.mail,0);f.x.completeFail=false;await check(f,'credentials_ready');assert.equal(f.c.create,1);assert.equal(f.c.complete,1);});
test('lost completion acknowledgment replays single commit',async()=>{const f=fixture();f.x.completeLost=true;await check(f,'completion_pending');await check(f,'credentials_ready');assert.equal(f.c.create,1);assert.equal(f.c.mail,1);});
test('tampered encrypted login blocks completion',async()=>{const f=fixture();f.x.completeFail=true;await check(f,'completion_pending');const row=f.rows.get(f.user.id);row.loginEnvelope.tag='AAAAAAAAAAAAAAAAAAAAAA';f.x.completeFail=false;await check(f,'completion_pending');assert.equal(f.c.complete,0);assert.equal(f.c.create,1);});
test('paid activation race blocks trial completion',async()=>{const f=fixture();const create=f.provider.create;f.provider.create=async(...a)=>{const v=await create(...a);f.x.paid=true;return v;};await check(f,'completion_pending');assert.equal(f.c.complete,0);assert.ok(f.lock);});
