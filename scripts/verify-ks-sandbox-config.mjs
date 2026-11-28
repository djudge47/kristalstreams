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
}else console.log('KS_SANDBOX_PREFLIGHT: skipped outside isolated recovery Preview');
