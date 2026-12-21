import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWebsiteReceiptReader} from '../_server/ks-website-receipts.js';
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const env={VERCEL_ENV:'production',VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',VITE_SUPABASE_ANON_KEY:'fictional-public',SUPABASE_SERVICE_ROLE_KEY:'fictional-service'};
const fixture={user_id:id,livemode:true,tier:'bronze',connections:1,duration_days:30,amount_cents:1700,currency:'usd',recorded_at:'2026-08-03T04:00:00Z'};
let user,rows,readError,authError,calls;
const reset=()=>{user={id,email_confirmed_at:'2026-01-01',is_anonymous:false};rows=[fixture];readError=null;authError=null;calls=[];};
function createClient(url,key){
 assert.equal(url,env.VITE_SUPABASE_URL);
 if(key===env.VITE_SUPABASE_ANON_KEY)return{auth:{getUser:async token=>{calls.push(['auth',token]);return{data:{user},error:authError};}}};
 assert.equal(key,env.SUPABASE_SERVICE_ROLE_KEY);
 const q={select:x=>{calls.push(['select',x]);return q;},eq:(k,v)=>{calls.push(['eq',k,v]);return q;},order:(k,o)=>{calls.push(['order',k,o]);return q;},limit:async n=>{calls.push(['limit',n]);return{data:rows,error:readError};}};
 return{from:table=>{calls.push(['from',table]);return q;}};
}
async function invoke(patch={},environment=env){
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(v){this.body=v;return this;}};
 await createWebsiteReceiptReader({createClient,env:environment})({method:'GET',query:{view:'receipt-history'},headers:{authorization:'Bearer fictional'},...patch},res);
 assert.equal(res.headers['Cache-Control'],'private, no-store');assert.equal(res.headers.Vary,'Authorization');return res;
}
reset();let res=await invoke();assert.equal(res.code,200);assert.equal(res.body.accountId,id);assert.equal(res.body.receipts[0].amount_cents,1700);assert.equal(res.body.receipts[0].test_mode,false);assert.equal(res.body.hasMore,false);assert.deepEqual(Object.keys(res.body.receipts[0]).sort(),['amount_cents','connections','currency','duration_days','recorded_at','test_mode','tier']);assert.deepEqual(calls.filter(c=>c[0]==='eq'),[['eq','user_id',id],['eq','livemode',true]]);assert.ok(calls.some(c=>c[0]==='limit'&&c[1]===51));assert.equal(calls.filter(c=>c[0]==='from').length,1);
for(const method of ['POST','PUT','PATCH','DELETE','HEAD']){reset();res=await invoke({method});assert.equal(res.code,405);assert.equal(calls.length,0);}
for(const query of [{view:'receipt-history',user_id:other},{view:['receipt-history']},{}]){reset();res=await invoke({query});assert.equal(res.code,400);assert.equal(calls.length,0);}
reset();assert.equal((await invoke({headers:{}})).code,401);assert.equal(calls.length,0);
for(const u of [null,{id:other,is_anonymous:true,email_confirmed_at:'yes'},{id,email_confirmed_at:null}]){reset();user=u;res=await invoke();assert.equal(res.code,u?403:401);assert.ok(!calls.some(c=>c[0]==='from'));}
reset();authError={message:'private'};assert.equal((await invoke()).code,401);assert.ok(!calls.some(c=>c[0]==='from'));
for(const bad of [{...fixture,user_id:other},{...fixture,livemode:false},{...fixture,amount_cents:0},{...fixture,recorded_at:'invalid'},{...fixture,duration_days:0}]){reset();rows=[bad];res=await invoke();assert.equal(res.code,503);assert.equal(res.body.receipts,undefined);}
reset();rows=[];res=await invoke();assert.deepEqual(res.body.receipts,[]);
reset();rows=Array.from({length:51},()=>({...fixture}));res=await invoke();assert.equal(res.body.receipts.length,50);assert.equal(res.body.hasMore,true);
reset();readError={message:'private database error'};res=await invoke();assert.equal(res.code,503);assert.ok(!JSON.stringify(res.body).includes('private database'));
reset();rows=[{...fixture,livemode:false}];res=await invoke({}, {...env,VERCEL_ENV:'preview'});assert.equal(res.code,200);assert.equal(res.body.receipts[0].test_mode,true);assert.deepEqual(calls.filter(c=>c[0]==='eq'),[['eq','user_id',id],['eq','livemode',false]]);
reset();assert.equal((await invoke({}, {...env,VITE_SUPABASE_URL:'https://other.invalid'})).code,503);assert.equal(calls.length,0);
reset();assert.equal((await invoke({}, {...env,VERCEL_ENV:'development'})).code,404);assert.equal(calls.length,0);
const wrapper=await readFile('api/ks-payment-status.js','utf8'),stripe=await readFile('src/lib/stripe.ts','utf8');
assert.ok(wrapper.includes("req.query?.view==='receipt-history'?receipts(req,res):status(req,res)"));assert.ok(wrapper.includes("createRuntimeHandler('status')"));assert.ok(stripe.includes('checkoutIntentEnabled=false')&&stripe.includes('checkoutIntentLive=false'));
console.log('PASS: GET-only owner-bound website receipts, live/sandbox separation, bounded projection, wrong-owner and unconfirmed denial, no provider or payment operation, existing checkout locks unchanged');
