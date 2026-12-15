import assert from 'node:assert/strict';
export async function runConcurrentChecks({native,db,q,plan,user,request,reseller,revision,sponsor,counts}){
 const serviceRpcs=[
 'public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz)',
 'public.ks_bind_public_new_checkout(uuid,uuid,text)',
 'public.ks_public_checkout_recovery_candidates(uuid,uuid)',
 'public.ks_release_expired_public_checkout(uuid,uuid,text,timestamptz)'];
 const workerRpcs=[
 'ks_auto_execution_gateway.claim_next()',
 'ks_auto_execution_gateway.read_policy(uuid,text)',
 'ks_auto_execution_gateway.begin_claim(uuid,uuid,uuid,uuid,text,uuid,text,timestamptz,bigint,timestamptz)',
 'ks_auto_execution_gateway.invoke_claim(uuid,text,jsonb)',
 'ks_auto_execution_gateway.notify_claim(uuid,text,jsonb)'];
 // In the production candidate these remain revoked. Explicit grants here are
 // exercised only against the disposable native database.
 await db.exec('revoke all on schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;revoke all on all tables in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;revoke all on all functions in schema ks_auto_execution_gateway from public,anon,authenticated,service_role,authenticator,ks_auto_order_worker;');
 for(const f of serviceRpcs)await db.exec('grant execute on function '+f+' to service_role');
 await db.exec('grant usage on schema ks_auto_execution_gateway to ks_auto_order_worker');
 for(const f of workerRpcs)await db.exec('grant execute on function '+f+' to ks_auto_order_worker');
 const client=async(role)=>{const c=await native.connect(role==='ks_auto_order_worker'?'ks_auto_order_worker':'authenticator');if(role!=='ks_auto_order_worker')await c.query('set role '+role);return c;};
 const svc=await client('service_role'),anon=await client('anon'),auth=await client('authenticated'),worker=await client('ks_auto_order_worker'),svc2=await client('service_role'),svc3=await client('service_role'),svc4=await client('service_role'),worker2=await client('ks_auto_order_worker');
 let n=0;async function check(name,fn){await fn();n++;console.log('PASS native '+name);}
 const clean=()=>db.exec('truncate ks_auto_execution_gateway.public_checkout_releases,ks_auto_execution_gateway.public_checkout_holds,ks_auto_execution_gateway.dispatch_ledger,ks_auto_execution_gateway.claims,public.ks_live_provisioning_attempts,public.ks_live_reseller_dispatches,public.ks_live_checkout_requests,public.ks_setup_purchase_intents,public.ks_payment_receipts,public.ks_setup_order_queue,public.ks_roomba_trial_attempts,public.ks_preview_paid_fulfillments,public.iptv_customers restart identity cascade');
 const reserve=(c,tier,conn,owner,req=owner,balance=100000000)=>{const p=plan(tier,conn);return c.query("select public.ks_reserve_public_new_checkout($1,$2,$3,$4,'new_service','https://kristalstream.com',$5,$6,$7,$8,$9,$10,clock_timestamp()-interval '1 second') as v",[user(owner),request(req),tier,conn,`fixture${owner}@example.invalid`,reseller,p.id,p.fingerprint,p.cost,balance]).then(r=>r.rows[0].v);};
 const bind=(c,owner,req=owner,sid='cs_live_Fixture'+owner)=>c.query('select public.ks_bind_public_new_checkout($1,$2,$3) as v',[user(owner),request(req),sid]).then(r=>r.rows[0].v);
 const budget=async()=> (await q('select used_units::int,used_orders::int,outstanding_units::int from ks_auto_execution_gateway.public_catalog_budget($1,null,null)',[reseller]))[0];
 const settle=async(tier,conn,owner,sid='cs_live_Fixture'+owner)=>{const p=plan(tier,conn),days={bronze:30,silver:90,gold:180,platinum:365}[tier];await q("insert into public.ks_payment_receipts values($1,$2,$3,true,$4,$5,$6,$7,'usd',false,null,clock_timestamp())",[sid,'pi_Fixture'+owner,user(owner),tier,conn,days,p.price]);await q("insert into public.ks_setup_order_queue values($1,$2,$3,true,$4,$5,$6,$7,'usd','awaiting_activation',clock_timestamp())",[sid,'pi_Fixture'+owner,user(owner),tier,conn,days,p.price]);};
 const concurrent=async(promises,successes)=>{const outcomes=await Promise.allSettled(promises);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,successes,JSON.stringify(outcomes.map(x=>x.status==='fulfilled'?x.status:x.reason?.message)));return outcomes;};
 await check('role identities and grants match narrow service/worker boundary',async()=>{
  assert.deepEqual((await svc.query('select session_user as session,current_user as current')).rows[0],{session:'authenticator',current:'service_role'});
  assert.deepEqual((await worker.query('select session_user as session,current_user as current')).rows[0],{session:'ks_auto_order_worker',current:'ks_auto_order_worker'});
  for(const c of [anon,auth,worker])await assert.rejects(()=>reserve(c,'bronze',1,1),/permission denied/);
  for(const c of [svc,anon,auth])await assert.rejects(()=>c.query('select ks_auto_execution_gateway.claim_next()'),/permission denied/);
  for(const c of [svc,anon,auth,worker])await assert.rejects(()=>c.query('select * from ks_auto_execution_gateway.public_checkout_holds'),/permission denied/);
  for(const c of [svc,anon,auth,worker])await assert.rejects(()=>c.query('select * from ks_auto_execution_gateway.public_checkout_releases'),/permission denied/);
  await assert.rejects(()=>svc.query("select public.ks_reserve_live_checkout_request($1,$2,'bronze',1,'new_service','https://kristalstream.com','fixture1@example.invalid')",[user(1),request(1)]),/permission denied/);
 });
 await check('four simultaneous customers: at most three admitted',async()=>{
  await concurrent([svc,svc2,svc3,svc4].map((c,i)=>reserve(c,'bronze',1,i+1)),3);
  assert.deepEqual(await budget(),{used_units:3000000,used_orders:3,outstanding_units:3000000});await clean();
 });
 await check('simultaneous 24-credit orders: no 48-credit overspend',async()=>{
  const out=await concurrent([reserve(svc,'gold',5,1),reserve(svc2,'gold',5,2)],1);
  assert(out.some(x=>x.status==='rejected'&&/capacity_unavailable/.test(x.reason?.message)));
  assert.deepEqual(await budget(),{used_units:24000000,used_orders:1,outstanding_units:24000000});await clean();
 });
 await check('simultaneous provider balance commitments preserve two credits',async()=>{
  await concurrent([reserve(svc,'bronze',2,1,1,5000000),reserve(svc2,'bronze',2,2,2,5000000)],1);
  assert.deepEqual(await budget(),{used_units:2000000,used_orders:1,outstanding_units:2000000});await clean();
 });
 await check('simultaneous requests for same owner, different IDs: one hold',async()=>{
  await concurrent([reserve(svc,'bronze',1,1,1),reserve(svc2,'gold',1,1,5)],1);
  assert.deepEqual(await counts(),{holds:1,requests:1});await clean();
 });
 await check('same owner and exact request replay on separate connections: same immutable hold',async()=>{
  const [a,b]=await Promise.all([reserve(svc,'silver',2,1),reserve(svc2,'silver',2,1)]);
  assert.deepEqual(a,b);assert.deepEqual(await counts(),{holds:1,requests:1});await clean();
 });
 await check('real existing-customer assertion blocks trial and CRM email',async()=>{
  await q('insert into public.ks_roomba_trial_attempts values($1)',[user(1)]);
  await assert.rejects(()=>reserve(svc,'bronze',1,1),/existing_streaming_access_requires_review/);
  await clean();await q("insert into public.iptv_customers(email) values('FIXTURE1@EXAMPLE.INVALID')");
  await assert.rejects(()=>reserve(svc,'bronze',1,1),/existing_streaming_access_requires_review/);await clean();
 });
 await check('release locks owner and reseller, then allows one explicit new request without rebinding old reference',async()=>{
  await reserve(svc,'gold',5,1);await bind(svc,1);
  await db.exec("alter table public.ks_live_checkout_requests disable trigger ks_live_checkout_request_history;update public.ks_live_checkout_requests set created_epoch=floor(extract(epoch from clock_timestamp()))-7200,expires_epoch=floor(extract(epoch from clock_timestamp()))-3600;alter table public.ks_live_checkout_requests enable trigger ks_live_checkout_request_history");
  await svc.query('begin');
  await svc.query("select public.ks_release_expired_public_checkout($1,$2,'cs_live_Fixture1',clock_timestamp()-interval '1 second')",[user(1),request(1)]);
  let finished=false;const next=reserve(svc2,'platinum',5,1,5,49000000).finally(()=>{finished=true});
  await new Promise(r=>setTimeout(r,100));assert.equal(finished,false);
  await svc.query('commit');assert.equal((await next).request_id,request(5));
  await assert.rejects(()=>bind(svc,1),/new_service_checkout_requires_review/);
  assert.deepEqual(await budget(),{used_units:47000000,used_orders:1,outstanding_units:47000000});await clean();
 });
 await check('paid receipt race: two real worker connections claim a paid order once',async()=>{
  await reserve(svc,'gold',3,1);await bind(svc,1);await settle('gold',3,1);
  const claim=async c=>(await c.query('select ks_auto_execution_gateway.claim_next() as v')).rows[0].v;
  const results=await Promise.all([claim(worker),claim(worker2)]);
  assert.equal(results.filter(x=>x.state==='claimed_no_dispatch').length,1);
  assert.equal(results.filter(x=>x.state==='no_order'||x.state==='requires_review').length,1);
  const a=results.find(x=>x.state==='claimed_no_dispatch');assert.equal(a.mayDispatch,false);
  const policy=(await worker.query('select ks_auto_execution_gateway.read_policy($1,$2) as v',[a.claimId,reseller])).rows[0].v;
  assert.equal(policy.policy.approvedCostUnits,'15000000');assert.equal(policy.policy.maxDailyUnits,'47000000');
  assert.equal(policy.policy.minimumReserveUnits,'2000000');assert.equal(policy.policy.maxDailyOrders,3);assert.equal(policy.budget.reservedAndSpentUnits,'0');
  await clean();
 });
 await check('unpaid hold cannot be claimed; relocking denies receipt claims',async()=>{
  await reserve(svc,'bronze',1,1);await bind(svc,1);
  assert.equal((await worker.query('select ks_auto_execution_gateway.claim_next() as v')).rows[0].v.state,'no_order');
  await settle('bronze',1,1);
  await db.exec('update ks_auto_execution_gateway.control set enabled=false');
  assert.equal((await worker.query('select ks_auto_execution_gateway.claim_next() as v')).rows[0].v.state,'locked');
  await assert.rejects(()=>reserve(svc,'bronze',1,2),/public_checkout_locked/);
  await db.exec("update ks_auto_execution_gateway.control set enabled=true,enabled_until=clock_timestamp()+interval '4 hours'");
  await clean();
 });
 await check('wrong amount or non-held paid order cannot be automatically claimed',async()=>{
  await reserve(svc,'silver',5,1);await bind(svc,1);await settle('silver',5,1);
  await db.exec("update public.ks_setup_order_queue set amount_cents=amount_cents+1 where checkout_session_id='cs_live_Fixture1'");
  assert.equal((await worker.query('select ks_auto_execution_gateway.claim_next() as v')).rows[0].v.state,'no_order');
  await clean();
 });
 console.log('PASS '+n+' native role/concurrency and worker-claim groups; isolated fixtures only; no provider, Stripe, mail, or live database writes.');
}
