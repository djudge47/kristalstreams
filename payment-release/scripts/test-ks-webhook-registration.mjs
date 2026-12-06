import assert from 'node:assert/strict';
import handler,{config} from '../../api/ks-stripe-webhook.js';
assert.equal(config.api.bodyParser,false);
const before={...process.env};
try{
 process.env.KS_LIVE_RUNTIME_ENABLED='false';
 for(const environment of ['preview','production','development',undefined]){
  for(const flag of ['true','false',undefined]){
   if(environment===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=environment;
   if(flag===undefined)delete process.env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED;else process.env.KS_LIVE_RECEIPT_WEBHOOK_ENABLED=flag;
   for(const method of ['GET','POST']){
    let status,body,cache;
    const req={method,get headers(){throw Error('locked handler must not inspect headers');}};
    const res={setHeader(k,v){if(k==='Cache-Control')cache=v;},status(s){status=s;return this;},json(v){body=v;return this;}};
    await handler(req,res);
    assert.equal(status,503);assert.deepEqual(body,{code:'webhook_locked'});assert.equal(cache,'no-store');
   }
  }
 }
 console.log('PASS 24 registered webhook lock cases; no request body, credentials or network accessed');
}finally{
 for(const key of ['VERCEL_ENV','KS_LIVE_RECEIPT_WEBHOOK_ENABLED','KS_LIVE_RUNTIME_ENABLED']){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
}
