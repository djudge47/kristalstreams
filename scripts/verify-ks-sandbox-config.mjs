// Read-only checkout preflight. Never print keys, account details, balances or errors from Stripe.
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='recovery-full-website-20261127'){
 const key=(process.env.STRIPE_SANDBOX_SECRET_KEY||'').trim();
 if(!/^sk_test_[A-Za-z0-9]+$/.test(key)){console.error('KS_SANDBOX_PREFLIGHT: missing_or_non_test_key');process.exit(1);}
 try {
  const r=await fetch('https://api.stripe.com/v1/balance',{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok){console.error('KS_SANDBOX_PREFLIGHT: Stripe authentication not confirmed, HTTP '+r.status);process.exit(1);}
  const b=await r.json();
  if(b.livemode!==false||b.object!=='balance'){console.error('KS_SANDBOX_PREFLIGHT: unexpected payment environment');process.exit(1);}
  console.log('KS_SANDBOX_PREFLIGHT: PASS - test credentials authenticated, livemode=false, no payment created.');
 }catch{console.error('KS_SANDBOX_PREFLIGHT: verification unavailable');process.exit(1);}
 // Verify the configured server credentials only against the replacement project's known URL.
 const expected='https://jvmaliylbifeboxavrox.supabase.co';
 const url=(process.env.VITE_SUPABASE_URL||'').trim().replace(/\/$/,'');
 const anon=(process.env.VITE_SUPABASE_ANON_KEY||'').trim();
 const service=(process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 if(url!==expected){console.error('KS_DATABASE_PREFLIGHT: project URL does not match replacement Supabase');process.exit(1);}
 if(!anon||!service||anon===service){console.error('KS_DATABASE_PREFLIGHT: missing or invalid server configuration');process.exit(1);}
 try{
   const endpoint=expected+'/rest/v1/ks_checkout_requests?select=request_id&limit=0';
   const opts=k=>({method:'HEAD',redirect:'error',headers:{apikey:k,Authorization:'Bearer '+k},signal:AbortSignal.timeout(12000)});
   const a=await fetch(endpoint,opts(anon));
   const s=await fetch(endpoint,opts(service));
   if(![401,403,404].includes(a.status)||!s.ok){console.error('KS_DATABASE_PREFLIGHT: access verification failed; public HTTP '+a.status+', server HTTP '+s.status);process.exit(1);}
   console.log('KS_DATABASE_PREFLIGHT: PASS - replacement database server read verified; browser access blocked.');
 }catch{console.error('KS_DATABASE_PREFLIGHT: verification unavailable');process.exit(1);}
}else console.log('KS_SANDBOX_PREFLIGHT: skipped outside isolated recovery Preview');
