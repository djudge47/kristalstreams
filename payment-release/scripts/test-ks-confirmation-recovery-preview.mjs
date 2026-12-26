import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConfirmationRecoveryPreview, recoveryReviewDigest } from '../_server/ks-confirmation-recovery-preview.js';

const time = Date.parse('2026-12-25T20:00:00Z');
const sid = 'cs_live_FixtureOnly', uid = '11111111-1111-4111-8111-111111111111', intent = 'pi_FixtureOnly';
const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ks-recovery-fixture-')), file=join(dir,'state.db');
  let db = new DatabaseSync(file);
  db.exec("CREATE TABLE recovery(session TEXT PRIMARY KEY, digest TEXT NOT NULL, claim_id TEXT NOT NULL, state TEXT NOT NULL, receipt TEXT)");
  const record={sessionId:sid,ownerId:uid,intentId:intent,amountCents:2000,tier:'bronze',connections:1,
    orderState:'setup_complete',loginEligible:true,linkVerified:true,originalAccepted:false,
    originalAttemptAt:'2026-12-18T14:22:13Z',expiresAt:'2027-01-18T14:22:04Z',
    recipient:'fixture@example.invalid',verifiedRecipient:'fixture@example.invalid'};
  const review={approved:true,providerSearchReviewed:true,originalAcceptanceFound:false,
    approverId:'fixture-admin',approvedAt:new Date(time-1000).toISOString(),digest:recoveryReviewDigest(record)};
  const payment={id:sid,livemode:true,mode:'payment',status:'complete',payment_status:'paid',
    client_reference_id:uid,currency:'usd',amount_total:2000,amount_subtotal:2000,
    metadata:{user_id:uid,plan:'bronze',connections:'1',interval:'monthly',duration_days:'30',price:'20'},
    payment_intent:{id:intent,livemode:true,status:'succeeded',currency:'usd',amount:2000,amount_received:2000,
      latest_charge:{id:'ch_FixtureOnly',livemode:true,payment_intent:intent,amount:2000,currency:'usd',
        paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}}};
  const f={record,review,payment,sends:[],reads:0,sendFail:false,ackFail:false,
    env:{VERCEL_ENV:'preview',KS_CONFIRMATION_RECOVERY_FIXTURE:'true'}};
  const state=()=>db.prepare('SELECT state FROM recovery WHERE session=?').get(sid)?.state;
  const store={
    async read(){ return {record:structuredClone(record),review:structuredClone(review),recoveryState:state()}; },
    async claim(session,digest,now){
      db.exec('BEGIN IMMEDIATE');
      try {
        const good=review.approved && review.providerSearchReviewed && !review.originalAcceptanceFound &&
          !record.originalAccepted && digest===review.digest && digest===recoveryReviewDigest(record) &&
          now-Date.parse(review.approvedAt)<600000;
        if(!good){db.exec('ROLLBACK');return {claimed:false};}
        const n=db.prepare("INSERT OR IGNORE INTO recovery VALUES(?,?,?,'claimed',NULL)").run(session,digest,'fixture-claim').changes;
        db.exec('COMMIT'); return {claimed:n===1,digest,claimId:'fixture-claim'};
      } catch(e){ db.exec('ROLLBACK');throw e; }
    },
    async finish(session,claimId,id){
      if(f.ackFail)throw Error('fixture acknowledgement lost');
      return db.prepare("UPDATE recovery SET state='accepted',receipt=? WHERE session=? AND claim_id=? AND state='claimed'").run(id,session,claimId).changes===1;
    },
    async uncertain(session,claimId){db.prepare("UPDATE recovery SET state='uncertain' WHERE session=? AND claim_id=? AND state='claimed'").run(session,claimId);}
  };
  f.run=(id=sid)=>createConfirmationRecoveryPreview({env:f.env,store,now:()=>time,
    payments:{async retrieve(){f.reads++;if(f.onPaymentRead)f.onPaymentRead();return structuredClone(payment);}},
    transport:{async send(v){f.sends.push(v);if(f.sendFail)throw Error('fixture transport uncertain');return {id:'fixture_provider_receipt'};}}})(id);
  f.state=state;
  f.restart=()=>{db.close();db=new DatabaseSync(file);};
  f.close=()=>{db.close();rmSync(dir,{recursive:true,force:true});};
  return f;
};
let count=0;
async function check(name,fn){const f=setup();try{await fn(f);count++;console.log('PASS '+name);}finally{f.close();}}
await check('default and production locked',async f=>{for(const env of [{},{VERCEL_ENV:'production',KS_CONFIRMATION_RECOVERY_FIXTURE:'true'}]){f.env=env;assert.equal((await f.run()).status,'locked');}assert.equal(f.reads,0);});
await check('sandbox payment blocked',async f=>{assert.equal((await f.run('cs_test_Fixture')).status,'invalid');assert.equal(f.sends.length,0);});
for(const [name,mutate] of [
 ['no approval',f=>f.review.approved=false],['no provider history review',f=>f.review.providerSearchReviewed=false],
 ['prior acceptance found',f=>f.review.originalAcceptanceFound=true],['original already accepted',f=>f.record.originalAccepted=true],
 ['review digest mismatch',f=>f.review.digest='different'],['approval expired',f=>f.review.approvedAt=new Date(time-600000).toISOString()],
 ['wrong recipient',f=>f.record.verifiedRecipient='other@example.invalid'],['not completed',f=>f.record.orderState='awaiting_activation'],
 ['login ineligible',f=>f.record.loginEligible=false],['unverified link',f=>f.record.linkVerified=false],
 ['service expired',f=>f.record.expiresAt=new Date(time-1).toISOString()],['original retry still safe',f=>f.record.originalAttemptAt=new Date(time-1000).toISOString()],
 ['wrong amount',f=>f.payment.amount_total=2100],['payment refunded',f=>f.payment.payment_intent.latest_charge.refunded=true],
 ['payment disputed',f=>f.payment.payment_intent.latest_charge.disputed=true],['wrong owner',f=>f.payment.client_reference_id='wrong'],
 ['payment changes during recheck',f=>f.onPaymentRead=()=>{if(f.reads===2)f.payment.payment_intent.latest_charge.refunded=true;}],
 ['recipient changes during recheck',f=>f.onPaymentRead=()=>{if(f.reads===2)f.record.recipient='other@example.invalid';}]
]) await check(name,async f=>{mutate(f);assert.equal((await f.run()).status,'requires_review');assert.equal(f.sends.length,0);});
await check('concurrent invokes reserve once; durable receipt',async f=>{
 const outcomes=await Promise.all([f.run(),f.run()]);
 assert.equal(outcomes.filter(x=>x.status==='accepted').length,1);
 assert.equal(f.sends.length,1);assert.equal(f.state(),'accepted');
 assert.equal(f.sends[0].idempotencyKey,'ks-confirmation-recovery/v1/'+sid);
 assert.equal(f.sends[0].payload.to[0],'fixture@example.invalid');
 assert.match(f.sends[0].payload.text,/https:\/\/www.kristalstream.com\/dashboard/);
 assert.doesNotMatch(f.sends[0].payload.text,/cs_live_|pi_|password|token/i);
 f.restart();assert.equal((await f.run()).status,'accepted');assert.equal(f.sends.length,1);
});
for(const key of ['sendFail','ackFail']) await check(key+' stops replay even after process restart',async f=>{
 f[key]=true;assert.equal((await f.run()).status,'requires_review');assert.equal(f.state(),'uncertain');
 f.restart();f[key]=false;assert.equal((await f.run()).status,'requires_review');assert.equal(f.sends.length,1);
});
console.log('PASS '+count+' recovery checks; SQLite only; no live network, email, Stripe or XUI');
