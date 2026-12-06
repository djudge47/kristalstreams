// Browser candidate. No persisted approval tokens, automatic execution or retries.
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const ref=s=>typeof s==='string'&&s.length<=200&&/^cs_live_[A-Za-z0-9]+$/.test(s);
const units=s=>typeof s==='string'&&/^[1-9][0-9]{0,12}$/.test(s);
import {livePilotUiEnabled} from '../../_shared/ks-pilot-ui.js';
export const liveAdminFulfillmentEnabled=livePilotUiEnabled;
export function reviewApproval(review,confirmation){
 if(!uuid(review?.attemptId)||!uuid(review.ownerId)||! /^[a-f0-9]{64}$/.test(review.reviewDigest||'')||!units(review.costUnits)||!units(review.balanceUnits)||BigInt(review.balanceUnits)<BigInt(review.costUnits)||review.mayDispatch!==false||review.confirmation!=='SPEND '+review.costUnits+' MICRO CREDITS'||confirmation!==review.confirmation)throw Error('Exact credit approval required.');
 return {attemptId:review.attemptId,ownerId:review.ownerId,reviewDigest:review.reviewDigest,costUnits:review.costUnits,balanceUnits:review.balanceUnits,confirmation};
}
export async function operatorRequest({enabled=false,operation,args,auth,fetcher=fetch,signal}){
 if(!enabled)throw Error('Fulfillment locked.');
 if(!['reserve','inspect','approve','execute','notify'].includes(operation))throw Error('Unsupported operation.');
 if(signal?.aborted)throw Error('Request cancelled.');
 const {data,error}=await auth.getSession(),s=data?.session;
 if(error||!s?.access_token||!uuid(s.user?.id)||signal?.aborted)throw Error('Administrator sign-in required.');
 const r=await fetcher('/api/ks-live-operator',{method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',signal,headers:{Authorization:'Bearer '+s.access_token,'Content-Type':'application/json'},body:JSON.stringify({operation,args})});
 if(!r.ok)throw Error('Operation needs review. Do not retry account creation blindly.');
 const v=await r.json(),latest=await auth.getSession();
 if(signal?.aborted||latest.error||latest.data?.session?.access_token!==s.access_token||latest.data?.session?.user.id!==s.user.id)throw Error('Administrator session changed.');
 if(operation==='reserve'){if(!uuid(v?.attemptId)||v.ownerId!==args.ownerId)throw Error('Reservation needs review.');return {attemptId:v.attemptId,ownerId:v.ownerId};}
 if(operation==='inspect'){if(v?.attemptId!==args.attemptId||v.ownerId!==args.ownerId)throw Error('Review binding changed.');reviewApproval(v,v.confirmation);return {attemptId:v.attemptId,ownerId:v.ownerId,reviewDigest:v.reviewDigest,costUnits:v.costUnits,balanceUnits:v.balanceUnits,confirmation:v.confirmation,mayDispatch:false};}
 if(operation==='approve'){if(v?.mayDispatch!==false||typeof v.approvalToken!=='string'||v.approvalToken.length>2048||! /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(v.approvalToken)||!Number.isFinite(Date.parse(v.expiresAt))||Date.parse(v.expiresAt)<=Date.now()||Date.parse(v.expiresAt)>Date.now()+120000)throw Error('Approval unavailable.');return {approvalToken:v.approvalToken,expiresAt:v.expiresAt};}
 if(operation==='execute'){if(!['credentials_ready','completion_pending','reconciliation_required'].includes(v?.state))throw Error('Account creation needs reconciliation.');return {state:v.state,replayed:v.replayed===true};}
 if(!['sent','locked','not_ready','requires_review','retry_notification_only'].includes(v?.status)||!ref(args.sessionId))throw Error('Notification needs review.');return {status:v.status};
}
