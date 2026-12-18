// Candidate only: do not import into production routes until storage, payment
// binding, provider availability and end-to-end recovery have been verified.
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {parseStreamingCredentialChoice} from '../../_shared/ks-streaming-credential-choice.js';
import {loginEncryptionKey} from './ks-live-login-envelope.js';

const purpose='ks-paid-new-service-credential-choice-v1';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const unavailable=()=>new Error('paid_credential_choice_unavailable');
const validContext=c=>c&&Object.keys(c).sort().join(',')==='kind,orderDigest,ownerId,requestId'&&c.kind==='new_service'&&uuid(c.ownerId)&&uuid(c.requestId)&&/^[a-f0-9]{64}$/.test(c.orderDigest||'');

// Reuse the existing app/trial compatibility policy without accepting usernames
// in either of the generated-account namespaces for a new paid custom login.
export function parsePaidCredentialChoice(input){
 const result=parseStreamingCredentialChoice(input);
 if(!result.ok)return result;
 if(result.choice.mode==='custom'&&/^ks_/i.test(result.choice.username))return {ok:false,reason:'username_invalid'};
 return result;
}

function keyFor(env){
 if(!env?.KS_LIVE_LOGIN_KEY_ID||typeof env.KS_LIVE_LOGIN_ENCRYPTION_KEY!=='string'||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LOGIN_ENCRYPTION_KEY||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LIVE_APPROVAL_KEY)throw unavailable();
 const {key:root,keyId}=loginEncryptionKey({KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID});
 try{return {key:Buffer.from(hkdfSync('sha256',root,Buffer.from('kristalstreams'),Buffer.from(purpose),32)),keyId};}finally{root.fill(0);}
}
function binding(c,keyId){
 if(!validContext(c))throw unavailable();
 return Buffer.from(JSON.stringify({purpose,version:1,keyId,kind:c.kind,ownerId:c.ownerId,requestId:c.requestId,orderDigest:c.orderDigest}));
}
function decode(value,length){
 if(typeof value!=='string'||value.length>2048||!(/^[A-Za-z0-9+/]+={0,2}$/).test(value))throw unavailable();
 const out=Buffer.from(value,'base64');
 if(out.toString('base64')!==value||(length!==undefined&&out.length!==length))throw unavailable();
 return out;
}

// Pure server-side operation; caller must derive owner and order from verified
// server data. No plaintext, user secrets, or password hashes go to Stripe.
export function sealPaidCredentialChoice(input,context,env){
 const parsed=parsePaidCredentialChoice(input);
 if(!parsed.ok)throw unavailable();
 let material,plain;
 try{
  material=keyFor(env);
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',material.key,iv);
  cipher.setAAD(binding(context,material.keyId));
  plain=Buffer.from(JSON.stringify(parsed.choice));
  const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);
  return {version:1,keyId:material.keyId,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
 }catch{throw unavailable();}finally{plain?.fill(0);material?.key.fill(0);}
}

// Only call after verifying the current authenticated owner and bound checkout
// request, then (for fulfillment) a successful, matching payment. Encryption
// is not authorization or proof of payment. Generated choice stores no login.
export function openPaidCredentialChoice(envelope,context,env){
 let material,plain,chunk;
 try{
  material=keyFor(env);
  if(!envelope||Object.keys(envelope).sort().join(',')!=='ciphertext,iv,keyId,tag,version'||envelope.version!==1||envelope.keyId!==material.keyId)throw unavailable();
  const decipher=createDecipheriv('aes-256-gcm',material.key,decode(envelope.iv,12));
  decipher.setAAD(binding(context,material.keyId));decipher.setAuthTag(decode(envelope.tag,16));
  chunk=decipher.update(decode(envelope.ciphertext));const final=decipher.final();
  try{plain=Buffer.concat([chunk,final]);}finally{final.fill(0);}
  const parsed=parsePaidCredentialChoice(JSON.parse(plain.toString('utf8')));
  if(!parsed.ok)throw unavailable();
  return parsed.choice;
 }catch{throw unavailable();}finally{plain?.fill(0);chunk?.fill(0);material?.key.fill(0);}
}
