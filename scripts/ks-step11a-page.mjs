import {writeFile} from 'node:fs/promises';
if(process.env.VERCEL_ENV!=='preview'||process.env.VITE_SUPABASE_URL!=='https://jvmaliylbifeboxavrox.supabase.co'||!process.env.VITE_SUPABASE_ANON_KEY)throw Error('preview_only');
const config=JSON.stringify({url:process.env.VITE_SUPABASE_URL,anon:process.env.VITE_SUPABASE_ANON_KEY});
await writeFile('dist/review.js',`const config=${config};
const form=document.querySelector('form'),out=document.querySelector('pre'),button=document.querySelector('button');
form.addEventListener('submit',async(event)=>{
 event.preventDefault();button.disabled=true;out.textContent='Checking administrator access and sandbox settlement...';
 const email=form.elements.email.value,password=form.elements.password.value;form.elements.password.value='';
 try{
 const r=await fetch(config.url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.anon,'Content-Type':'application/json'},body:JSON.stringify({email,password}),cache:'no-store',redirect:'error'});
 if(!r.ok)throw Error('Sign-in failed. Check your admin credentials.');
 const auth=await r.json();if(!auth.access_token)throw Error('Sign-in failed.');
 const review=await fetch('/api/ks-saved-worker-readiness',{headers:{Authorization:'Bearer '+auth.access_token},cache:'no-store',redirect:'error'});
 const data=await review.json();
 if(!review.ok)throw Error(review.status===403?'Administrator access required.':'Readiness check failed. No account was created.');
 out.textContent=JSON.stringify(data,null,2);
 }catch(e){out.textContent=e.message==='Administrator access required.'||e.message==='Sign-in failed. Check your admin credentials.'?e.message:'Check failed. No account was created.';}finally{button.disabled=false;}
});`);
await writeFile('dist/index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kristal Streams Preview Readiness</title><style>body{font:16px system-ui;max-width:650px;margin:48px auto;padding:0 18px;background:#f7f8fa;color:#172033}form{display:grid;gap:12px}input,button{font:inherit;padding:12px}button{background:#172033;color:white;border:0;border-radius:6px}pre{white-space:pre-wrap;background:white;padding:14px}</style><h1>Kristal Streams Preview</h1><p>Administrator readiness check only. No account creation or charges.</p><form><label>Admin email <input name="email" type="email" autocomplete="username" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label><button type="submit">Check worker readiness</button></form><pre aria-live="polite">Sign in using your existing administrator account.</pre><script src="/review.js" defer></script></html>');
