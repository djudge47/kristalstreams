import {createClient} from '@supabase/supabase-js';
const env=process.env;
let stage='configuration';
try {
 if(env.VERCEL_ENV!=='production'||env.KS_LIVE_EMAIL_ENABLED!=='false'||env.KS_LIVE_WORKER_ENABLED!=='false'||env.KS_LIVE_EXECUTION_STORE_ENABLED!=='false'||env.KS_LIVE_PROVIDER_WRITE_ENABLED!=='false'||env.KS_LIVE_PAYMENTS_ENABLED!=='false'||env.VITE_SUPABASE_URL!=='https://jvmaliylbifeboxavrox.supabase.co'||!env.SUPABASE_SERVICE_ROLE_KEY||!/^re_[A-Za-z0-9_-]{12,256}$/.test(env.KS_LIVE_RESEND_API_KEY||'')||! /^[0-9a-f-]{36}$/i.test(env.KS_LIVE_OPERATOR_ID||''))throw Error();
 // The operator authorized exactly this dated test, not a persistent mail job.
 const t=Date.now();
 if(t<Date.parse('2026-12-05T20:00:00Z')||t>=Date.parse('2026-12-06T05:00:00Z'))throw Error();
 stage='verified_operator';
 const client=createClient(env.VITE_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.auth.admin.getUserById(env.KS_LIVE_OPERATOR_ID);
 const u=data?.user;
 if(error||u?.id!==env.KS_LIVE_OPERATOR_ID||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at))||(u.banned_until&&Date.parse(u.banned_until)>t)||typeof u.email!=='string'||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email))throw Error();
 stage='resend';
 const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+env.KS_LIVE_RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'ks-admin-email-test/20261205/v1'},body:JSON.stringify({from:'Kristal Streams <noreply@kristalstream.com>',to:[u.email],subject:'Kristal Streams — Administrator email delivery test',text:'This is the authorized one-time Kristal Streams administrator email delivery test. No customer purchase, payment, streaming account or subscription has been created. Please confirm receipt.'})});
 if(!response.ok){console.error('Resend HTTP status '+response.status);await response.body?.cancel();throw Error();}
 const result=await response.json();
 if(typeof result?.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(result.id))throw Error();
 console.log(JSON.stringify({status:'PASS',resendAccepted:true,verifiedAdministrator:true,emailId:result.id,customerEmails:0,commercialExecution:false,databaseWrites:0,providerWrites:0}));
}catch{console.error('STOPPED: administrator email test at '+stage+'; if delivery is uncertain inspect Resend before attempting another send');process.exitCode=1;}
