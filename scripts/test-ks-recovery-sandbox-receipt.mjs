// Offline orchestration fixture; signature verification and database operations are mocked.
import {processRecoveryWebhook} from '../_server/ks-recovery-sandbox-receipt.js';
const cases=[
  [
    "disabled",
    {
      "enabled": false
    },
    503,
    0
  ],
  [
    "production rejected",
    {
      "environment": "production"
    },
    503,
    0
  ],
  [
    "live context rejected",
    {
      "live": true
    },
    503,
    0
  ],
  [
    "invalid signature",
    {
      "signature": "bad"
    },
    400,
    0
  ],
  [
    "oversize body",
    {
      "oversize": true
    },
    400,
    0
  ],
  [
    "live event rejected",
    {
      "eventLive": true
    },
    400,
    0
  ],
  [
    "unrelated event",
    {
      "type": "invoice.paid"
    },
    200,
    0
  ],
  [
    "unpaid event",
    {
      "paid": "unpaid"
    },
    200,
    0
  ],
  [
    "live checkout ID rejected",
    {
      "hintId": "cs_live_A"
    },
    400,
    0
  ],
  [
    "canonical checkout mismatch",
    {
      "canonicalId": "cs_test_B"
    },
    409,
    0
  ],
  [
    "missing checkout binding",
    {
      "bindingVersion": null
    },
    409,
    0
  ],
  [
    "invalid catalog",
    {
      "invalidCatalog": true
    },
    503,
    0
  ],
  [
    "wrong owner binding",
    {
      "wrongOwner": true
    },
    409,
    0
  ],
  [
    "storage failure",
    {
      "storageFailure": true
    },
    503,
    1
  ],
  [
    "unsafe activation response",
    {
      "activated": true
    },
    503,
    1
  ],
  [
    "valid sandbox receipt",
    {},
    200,
    1
  ],
  [
    "valid async payment",
    {
      "type": "checkout.session.async_payment_succeeded"
    },
    200,
    1
  ]
];
async function runFixtureCase(name,opts,expected,expectedWrites) {
 let writes=0,reads=0;
 const hintId=opts.hintId||"cs_test_A",userId="11111111-1111-4111-8111-111111111111";
 const context={environment:opts.environment||"preview",live:opts.live??false,admin:{},stripe:{
 webhooks:{constructEvent(_raw,signature){if(signature!=="fixture-good")throw Error("bad signature");return {livemode:opts.eventLive??false,type:opts.type||"checkout.session.completed",data:{object:{id:hintId,payment_status:opts.paid||"paid"}}};}},
 checkout:{sessions:{retrieve:async()=>{reads++;return {id:opts.canonicalId||hintId,livemode:false,metadata:{checkout_binding_version:opts.bindingVersion===null?undefined:"1"}};}}}
 }};
 const r=await processRecoveryWebhook({rawBody:new Uint8Array(opts.oversize?1048577:16),signature:opts.signature||"fixture-good",secret:"whsec_FictionalFixture",enabled:opts.enabled??true,context,
 validatePaidSession(){if(opts.invalidCatalog)throw Error("catalog");return {userId};},
 verifiedCheckoutIntent:async(session)=>({source:"authenticated_checkout",userId:opts.wrongOwner?"wrong":userId,sessionId:session.id}),
 recordPaymentReceipt:async()=>{writes++;if(opts.storageFailure)throw Error("storage");return {payment_recorded:true,order_queued:true,activated:opts.activated??false,provider_activated:false};}
 });
 if(r.status!==expected||writes!==expectedWrites)throw Error(name+" failed");
 if(expectedWrites===1&&reads!==1)throw Error(name+" canonical retrieval failed");
 if(r.status===200&&r.body.recorded!==(expectedWrites===1))throw Error(name+" result mismatch");
 return name;
}
for(const row of cases){await runFixtureCase(...row);console.log('PASS:',row[0]);}
console.log(cases.length+' sandbox webhook boundary checks passed');
