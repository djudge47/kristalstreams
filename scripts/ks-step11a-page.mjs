import {writeFile} from 'node:fs/promises';
if(process.env.VERCEL_ENV!=='preview'||process.env.VITE_SUPABASE_URL!=='https://jvmaliylbifeboxavrox.supabase.co'||!process.env.VITE_SUPABASE_ANON_KEY)throw Error('preview_only');
const config=JSON.stringify({url:process.env.VITE_SUPABASE_URL,anon:process.env.VITE_SUPABASE_ANON_KEY});
await writeFile('dist/review.js',`const config=${config};
const form=document.querySelector('form'),out=document.querySelector('pre'),button=document.querySelector('button');
const execute=document.querySelector('#execute'),confirm=document.querySelector('#confirm');let accessToken=null,balanceUnits=null;
form.addEventListener('submit',async(event)=>{
 event.preventDefault();button.disabled=true;execute.disabled=true;accessToken=null;balanceUnits=null;confirm.value='';out.textContent='Checking administrator access and sandbox settlement...';
 const email=form.elements.email.value,password=form.elements.password.value;form.elements.password.value='';
 try{
 const r=await fetch(config.url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.anon,'Content-Type':'application/json'},body:JSON.stringify({email,password}),cache:'no-store',redirect:'error'});
 if(!r.ok)throw Error('Sign-in failed. Check your admin credentials.');
 const auth=await r.json();if(!auth.access_token)throw Error('Sign-in failed.');
 const review=await fetch('/api/ks-saved-worker-readiness',{headers:{Authorization:'Bearer '+auth.access_token},cache:'no-store',redirect:'error'});
 const data=await review.json();
 if(!review.ok)throw Error(review.status===403?'Administrator access required.':'Readiness check failed. No account was created.');
 out.textContent=JSON.stringify(data,null,2);
 if(data.administratorVerified===true&&data.providerReviewReady===true&&data.creditCost===1&&Number.isSafeInteger(data.availableCredits*1000000)){accessToken=auth.access_token;balanceUnits=String(data.availableCredits*1000000);execute.disabled=false;}
 }catch(e){out.textContent=e.message==='Administrator access required.'||e.message==='Sign-in failed. Check your admin credentials.'?e.message:'Check failed. No account was created.';}finally{button.disabled=false;}
});
execute.addEventListener('click',async()=>{
 if(!accessToken||!balanceUnits||confirm.value!=='SPEND 1 CREDIT'){out.textContent='Enter SPEND 1 CREDIT to confirm the single real provider charge.';return;}
 execute.disabled=true;button.disabled=true;confirm.value='';out.textContent='Checking activation authorization...';
 try{const r=await fetch('/api/ks-saved-order-execute',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:JSON.stringify({confirmation:'SPEND 1 CREDIT',expectedBalanceUnits:balanceUnits}),cache:'no-store',redirect:'error'});const result=await r.json();out.textContent=JSON.stringify(result,null,2);}catch{out.textContent='Result unavailable. Do not retry until the order is reconciled.';}finally{accessToken=null;balanceUnits=null;button.disabled=false;}
});`);
await writeFile('dist/index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kristal Streams Preview Readiness</title><style>body{font:16px system-ui;max-width:650px;margin:48px auto;padding:0 18px;background:#f7f8fa;color:#172033}form{display:grid;gap:12px}input,button{font:inherit;padding:12px}button{background:#172033;color:white;border:0;border-radius:6px}pre{white-space:pre-wrap;background:white;padding:14px}</style><h1>Kristal Streams Preview</h1><p>Administrator-only controlled test. Existing sandbox payment; maximum one real reseller credit. Execution remains locked unless separately armed.</p><form><label>Admin email <input name="email" type="email" autocomplete="username" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label><button type="submit">Check worker readiness</button></form><section><p>After readiness is verified, type SPEND 1 CREDIT to authorize only the saved Bronze test order.</p><input id="confirm" autocomplete="off" aria-label="Credit confirmation"><button id="execute" type="button" disabled>Run one-credit test</button></section><pre aria-live="polite">Sign in using your existing administrator account.</pre><script src="/review.js" defer></script></html>');
