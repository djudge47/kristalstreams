// Version 2 is isolated from the legacy paid login envelope. The existing
// production SQL rejects version 2 until an independently reviewed release.
import {createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes} from 'node:crypto';
import {loginEncryptionKey,generateStreamingLogin} from './ks-live-login-envelope.js';
import {parsePaidCredentialChoice} from './ks-paid-credential-reservation.js';
import {normalizeStreamingDisplayName} from '../../_shared/ks-streaming-credential-choice.js';
import {validPaidChoiceActivationLogin} from '../../_shared/ks-paid-choice-login.js';

const purpose='ks-paid-choice-activation-v2';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const ref=(v,prefix)=>typeof v==='string'&&v.length<=200&&new RegExp('^'+prefix+'[A-Za-z0-9]+$').test(v);
const fail=()=>new Error('paid_choice_activation_unavailable');
export const paidChoiceUsernameHash=username=>createHash('sha256').update(username).digest('hex');

function keyFor(env){
 if(!env?.KS_LIVE_LOGIN_KEY_ID||typeof env.KS_LIVE_LOGIN_ENCRYPTION_KEY!=='string'||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LOGIN_ENCRYPTION_KEY||env.KS_LIVE_LOGIN_ENCRYPTION_KEY===env.KS_LIVE_APPROVAL_KEY)throw fail();
 const {key:root,keyId}=loginEncryptionKey({KS_LOGIN_ENCRYPTION_KEY:env.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:env.KS_LIVE_LOGIN_KEY_ID});
 try{return {key:Buffer.from(hkdfSync('sha256',root,Buffer.from('kristalstreams'),Buffer.from(purpose),32)),keyId};}finally{root.fill(0);}
}
function aad(c,keyId){
 if(!c||Object.keys(c).sort().join(',')!=='attemptId,choiceId,mode,orderDigest,ownerId,paymentIntentId,requestId,reviewDigest,sessionId'||![c.attemptId,c.choiceId,c.ownerId,c.requestId].every(uuid)||!ref(c.sessionId,'cs_live_')||!ref(c.paymentIntentId,'pi_')||!digest(c.orderDigest)||!digest(c.reviewDigest)||!['custom','generated'].includes(c.mode))throw fail();
 return Buffer.from(JSON.stringify({purpose,version:2,keyId,ownerId:c.ownerId,requestId:c.requestId,choiceId:c.choiceId,sessionId:c.sessionId,paymentIntentId:c.paymentIntentId,attemptId:c.attemptId,orderDigest:c.orderDigest,reviewDigest:c.reviewDigest,mode:c.mode}));
}
function checkedProfile(p,mode){
 if(!p||Object.keys(p).sort().join(',')!=='displayName,mode,password,username'||p.mode!==mode||!p.displayName||normalizeStreamingDisplayName(p.displayName)!==p.displayName||!validPaidChoiceActivationLogin({username:p.username,password:p.password},mode))throw fail();
 return {mode,displayName:p.displayName,username:p.username,password:p.password};
}
function decode(s,n){if(typeof s!=='string'||s.length>2048||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))throw fail();const b=Buffer.from(s,'base64');if(b.toString('base64')!==s||(n!==undefined&&b.length!==n))throw fail();return b;}

export function materializePaidChoiceActivation(choice){
 const p=parsePaidCredentialChoice(choice);if(!p.ok)throw fail();
 const c=p.choice;if(c.mode==='custom')return checkedProfile(c,'custom');
 return checkedProfile({...generateStreamingLogin(),mode:c.mode,displayName:c.displayName},'generated');
}
export function sealPaidChoiceActivation(profile,context,env){
 let m,plain;
 try{m=keyFor(env);const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',m.key,iv);cipher.setAAD(aad(context,m.keyId));plain=Buffer.from(JSON.stringify(checkedProfile(profile,context.mode)));const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);return {version:2,keyId:m.keyId,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};}catch{throw fail();}finally{plain?.fill(0);m?.key.fill(0);}
}
export function openPaidChoiceActivation(envelope,context,env){
 let m,plain,chunk;
 try{m=keyFor(env);if(!envelope||Object.keys(envelope).sort().join(',')!=='ciphertext,iv,keyId,tag,version'||envelope.version!==2||envelope.keyId!==m.keyId)throw fail();const d=createDecipheriv('aes-256-gcm',m.key,decode(envelope.iv,12));d.setAAD(aad(context,m.keyId));d.setAuthTag(decode(envelope.tag,16));chunk=d.update(decode(envelope.ciphertext));const final=d.final();try{plain=Buffer.concat([chunk,final]);}finally{final.fill(0);}return checkedProfile(JSON.parse(plain.toString('utf8')),context.mode);}catch{throw fail();}finally{plain?.fill(0);chunk?.fill(0);m?.key.fill(0);}
}
