import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {parsePaidCredentialChoice,sealPaidCredentialChoice,openPaidCredentialChoice} from '../_server/ks-paid-credential-reservation.js';
import {generateStreamingLogin,sealStreamingLogin,openStreamingLogin} from '../_server/ks-live-login-envelope.js';

const env={KS_LIVE_LOGIN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),KS_LIVE_LOGIN_KEY_ID:'fixture-v1'};
const ctx={kind:'new_service',ownerId:randomUUID(),requestId:randomUUID(),orderDigest:randomBytes(32).toString('hex')};
const custom={mode:'custom',displayName:'Family Room',username:'FixtureViewer26',password:'FixtureLogin1234'};
const generated={mode:'generated',displayName:'Living Room'};

test('custom login preserves exact case and choice, without plaintext in storage',()=>{
 const encrypted=sealPaidCredentialChoice(custom,ctx,env);
 assert.deepEqual(openPaidCredentialChoice(encrypted,ctx,env),custom);
 for(const v of [custom.username,custom.password,custom.displayName])assert.equal(JSON.stringify(encrypted).includes(v),false);
 assert.notEqual(encrypted.iv,sealPaidCredentialChoice(custom,ctx,env).iv);
});
test('generated mode is valid and never stores credentials before payment',()=>{
 assert.deepEqual(openPaidCredentialChoice(sealPaidCredentialChoice(generated,ctx,env),ctx,env),generated);
 assert.equal(parsePaidCredentialChoice({...generated,password:custom.password}).ok,false);
});
test('rejects weak and invalid credentials and reserved generated namespaces',()=>{
 for(const input of [{...custom,username:'short'},{...custom,username:'ks_existing123'},{...custom,username:'KST_existing123'},{...custom,password:'short123'},{...custom,password:'passwordletters'},{...custom,password:custom.username},{...custom,extra:'unexpected'}]){
  assert.equal(parsePaidCredentialChoice(input).ok,false);assert.throws(()=>sealPaidCredentialChoice(input,ctx,env),/^Error: paid_credential_choice_unavailable$/);
 }
});
test('another customer, request, order or renewal cannot open the reservation',()=>{
 const encrypted=sealPaidCredentialChoice(custom,ctx,env);
 for(const changed of [{...ctx,ownerId:randomUUID()},{...ctx,requestId:randomUUID()},{...ctx,orderDigest:randomBytes(32).toString('hex')},{...ctx,kind:'renewal'},{...ctx,extra:true}])assert.throws(()=>openPaidCredentialChoice(encrypted,changed,env),/^Error: paid_credential_choice_unavailable$/);
 assert.throws(()=>sealPaidCredentialChoice(custom,{...ctx,kind:'renewal'},env));
});
test('ciphertext and authentication tag tampering, malformed fields and wrong keys fail closed',()=>{
 const encrypted=sealPaidCredentialChoice(custom,ctx,env);
 for(const field of ['ciphertext','tag','iv']){
  const bytes=Buffer.from(encrypted[field],'base64');bytes[0]^=1;
  assert.throws(()=>openPaidCredentialChoice({...encrypted,[field]:bytes.toString('base64')},ctx,env));
 }
 for(const changed of [{...encrypted,version:2},{...encrypted,extra:'unexpected'},{...encrypted,ciphertext:'bad!'}])assert.throws(()=>openPaidCredentialChoice(changed,ctx,env));
 assert.throws(()=>openPaidCredentialChoice(encrypted,ctx,{...env,KS_LIVE_LOGIN_ENCRYPTION_KEY:randomBytes(32).toString('base64')}));
});
test('fails closed on missing live key, missing key ID or reused preview/approval key',()=>{
 for(const changed of [{},{...env,KS_LIVE_LOGIN_KEY_ID:''},{...env,KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY},{...env,KS_LIVE_APPROVAL_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY}])assert.throws(()=>sealPaidCredentialChoice(custom,ctx,changed));
});
test('legacy paid login envelope remains intact and separated from new selection envelopes',()=>{
 const legacyEnv={KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID};
 const legacyCtx={environment:'production',ownerId:ctx.ownerId,sessionId:'cs_live_FixtureOnly123',attemptId:randomUUID()};
 const original=generateStreamingLogin(),legacy=sealStreamingLogin(original,legacyCtx,legacyEnv);
 assert.deepEqual(openStreamingLogin(legacy,legacyCtx,legacyEnv),original);
 assert.throws(()=>openPaidCredentialChoice(legacy,ctx,env));
 assert.throws(()=>openStreamingLogin(sealPaidCredentialChoice(custom,ctx,env),legacyCtx,legacyEnv));
});
