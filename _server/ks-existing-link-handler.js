import {createHash} from 'node:crypto';
import {existingLinkInput} from '../_shared/ks-existing-link-input.js';

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const lineId = value => typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value);
const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const officialOrigin = 'https://www.kristalstream.com';
const response = (status, code) => ({status,body:{code}});
const unavailable = () => response(503,'unavailable');
const rejected = () => response(422,'not_verified');

// Only the authenticated user's verified identity is accepted as the actor.
// The database controls scope, reservations, conflicts and rate limits.
// Provider credential verification uses only a read adapter; it never returns credentials.
export function createExistingLinkHandler({enabled,authenticate,reserve,verify,complete,fail,now=Date.now}={}) {
  return async ({method,headers={},body}) => {
    if (method !== 'POST') return response(405,'method_not_allowed');
    if (!enabled?.()) return unavailable();
    if (headers.origin !== officialOrigin || !/^application\/json(?:\s*;|$)/i.test(headers['content-type']||'')) return response(403,'forbidden');
    const authorization = headers.authorization;
    if (typeof authorization !== 'string' || authorization.length > 8192 ||
        !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)) return response(401,'sign_in_required');
    const input=existingLinkInput(body);
    if (!input) return rejected();
    let actor, reservation;
    let finished=false;
    let outcome='unavailable';
    try {
      actor=await authenticate(authorization.slice(7));
      if (!uuid(actor?.id)||actor.is_anonymous===true||!time(actor.email_confirmed_at)||
          typeof actor.email!=='string'||actor.email.length>254||!actor.email.includes('@')) return response(401,'sign_in_required');
      const fingerprint=createHash('sha256').update(input.username.toLowerCase()).digest('hex');
      reservation=await reserve({actor:actor.id,email:actor.email.trim().toLowerCase(),confirmedAt:actor.email_confirmed_at,username:input.username,fingerprint});
      if (reservation?.code==='locked') return unavailable();
      if (reservation?.code==='limited') return response(429,'try_later');
      if (reservation?.code==='rejected') return rejected();
      if (reservation?.code!=='reserved'||!uuid(reservation.attemptId)||!lineId(reservation.lineId)) return unavailable();

      const line=await verify(reservation.lineId,input);
      if (!line||line.passwordVerified!==true||line.id!==reservation.lineId||line.username!==input.username||
          line.trial!==false||line.enabled!==true||line.adminEnabled!==true||!time(line.expiresAt)||
          Date.parse(line.expiresAt)<=now()||!Number.isInteger(line.connections)||line.connections<1||line.connections>32) {
        outcome='rejected'; return rejected();
      }
      if (!enabled()) return unavailable();
      const result=await complete({attemptId:reservation.attemptId,actor:actor.id,
        email:actor.email.trim().toLowerCase(),confirmedAt:actor.email_confirmed_at,
        username:line.username,lineId:line.id,expiresAt:line.expiresAt,connections:line.connections});
      finished=result?.code==='linked';
      if (result?.code==='linked') return response(200,'linked');
      if (result?.code==='rejected') {outcome='rejected';return rejected();}
      return unavailable();
    } catch (err) {
      // The provider maps credential mismatch to a fixed error, never raw input.
      if (err?.code==='KS_EXISTING_LOGIN_REJECTED') {outcome='rejected';return rejected();}
      return unavailable();
    } finally {
      if (!finished&&uuid(actor?.id)&&uuid(reservation?.attemptId)) {
        try {await fail({attemptId:reservation.attemptId,actor:actor.id,outcome});} catch {/* fail closed; reservation expires */}
      }
      input.password='';
    }
  };
}
