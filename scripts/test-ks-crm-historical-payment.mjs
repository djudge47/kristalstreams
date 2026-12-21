import assert from 'node:assert/strict';
import {createHistoricalPaymentHandler} from '../_server/ks-crm-historical-payment.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const env={VERCEL_ENV:'production',KS_CRM_HISTORICAL_PAYMENT_ENABLED:'true',VITE_SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture-anon',SUPABASE_SERVICE_ROLE_KEY:'fixture-service'};
let actor={id:id(1),email:'djudge47@gmail.com',email_confirmed_at:'2020-01-01'},calls=0;
const createClient=(_url,key)=>key==='fixture-anon'?{auth:{getUser:async()=>({data:{user:actor}})}}:{rpc:async(name,args)=>{assert.equal(name,'ks_crm_historical_payment');calls++;return {data:{customerId:args.p_customer,paymentId:args.p_payment??args.p_operation,operationId:args.p_operation}};}};
const body={customerId:id(2),panelId:7,operationId:id(3),paymentId:null,expected:null,proposed:{amountCents:7500,paidDate:'2020-01-01',method:'cash'},reason:'Verified cash receipt',confirmed:true};
const req={method:'POST',headers:{origin:'https://kristalstream.com',host:'kristalstream.com','content-type':'application/json',authorization:'Bearer fixture'},query:{view:'historical-payment'},body};
async function run(changes={},settings=env){let status,result;await createHistoricalPaymentHandler({env:settings,createClient})({...req,...changes},{setHeader(){},status(v){status=v;return this;},json(v){result=v;}});return {status,result};}
assert.equal((await run({}, {...env,VERCEL_ENV:'preview'})).status,503);
assert.equal((await run({method:'GET'})).status,405);
assert.equal((await run({headers:{...req.headers,origin:'https://other.example'}})).status,403);
assert.equal((await run({body:{...body,confirmed:false}})).status,400);
assert.equal((await run({body:{...body,proposed:{...body.proposed,amountCents:0}}})).status,400);
assert.equal((await run({body:{...body,proposed:{...body.proposed,paidDate:'2020-02-31'}}})).status,400);
actor.email='other@example.com';assert.equal((await run()).status,403);
assert.equal(calls,0);actor.email='djudge47@gmail.com';
const result=await run();assert.equal(result.status,200);assert.equal(result.result.serviceUpdated,false);assert.equal(result.result.paymentId,id(3));assert.equal(calls,1);
console.log('PASS: disabled preview, method/origin/input/auth restrictions; exact admin receipt RPC, no provider operation.');
